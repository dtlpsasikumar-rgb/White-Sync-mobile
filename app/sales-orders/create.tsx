import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Colors, Radius, manrope } from '@/constants/theme';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SectionCard } from '@/components/ui/Midnight';
import { apiGet, apiPost, apiPut, uploadFile } from '@/utils/api';
import { apiUrl } from '@/constants/config';
import { searchItemsByBrand, RequestItem, NEW_CUSTOMER_PLACEHOLDER } from '@/services/quotationRequest';
import { Customer, searchCustomers } from '@/services/frappeSearch';
import { getOrderFiles, type OrderFile } from '@/services/orderFiles';
import { readAttachment } from '@/services/attachmentsApi';
import { team } from '@/services/teamApi';
import { takePhoto } from '@/components/team/Attach';

type Attachment = { uri: string; name: string; type: string };
type Line = { key: number; item: RequestItem | null; query: string; results: RequestItem[]; qty: string };

const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dmy = (iso: string) => {
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}-${m}-${y}` : iso;
};

/** Customer Purchase Order: customer, attachments, date, then items (one brand for all items, item, quantity). Saved to ERP. */
export default function CreateSalesOrderScreen() {
    const { edit_id } = useLocalSearchParams<{ edit_id?: string }>();
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const insets = useSafeAreaInsets();

    const [customer, setCustomer] = useState<Customer | null>(null);
    const [customerQuery, setCustomerQuery] = useState('');
    const [customerResults, setCustomerResults] = useState<Customer[]>([]);
    const [attachments, setAttachments] = useState<Attachment[]>([]);
    // Files already on the order being edited.
    const [existingFiles, setExistingFiles] = useState<OrderFile[]>([]);
    const [orderDate, setOrderDate] = useState(todayIso());
    const [showDate, setShowDate] = useState(false);
    const [instructions, setInstructions] = useState('');
    // A customer that is not in ERP yet: typed here instead of picked.
    const [newCustomer, setNewCustomer] = useState('');
    const [notes, setNotes] = useState('');
    const [poNo, setPoNo] = useState('');
    const [brands, setBrands] = useState<string[]>([]);
    const [lines, setLines] = useState<Line[]>([{ key: 1, item: null, query: '', results: [], qty: '' }]);
    const [nextKey, setNextKey] = useState(2);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [brand, setBrand] = useState('');
    const [brandOpen, setBrandOpen] = useState(false);

    // Brands for the item lines
    useEffect(() => {
        (async () => {
            const cookies = await SecureStore.getItemAsync('session_cookies');
            const res = await apiGet(apiUrl('/api/resource/Brand?fields=%5B%22name%22%5D&order_by=name%20asc&limit_page_length=0'), cookies);
            if (res.ok) setBrands(((res.data as any)?.data || []).map((b: any) => b.name));
        })();
    }, []);

    // Customer search (enabled customers only)
    useEffect(() => {
        const q = customerQuery.trim();
        if (q.length < 2 || customer) { setCustomerResults([]); return; }
        const h = setTimeout(async () => {
            const r = await searchCustomers(q);
            setCustomerResults(r.ok ? r.data : []);
        }, 300);
        return () => clearTimeout(h);
    }, [customerQuery, customer]);

    // Editing an existing order: load its customer, date, items and attachment
    useEffect(() => {
        if (!edit_id) return;
        (async () => {
            setLoading(true);
            try {
                const cookies = await SecureStore.getItemAsync('session_cookies');
                const res = await apiGet(apiUrl(`/api/resource/Sales Order/${encodeURIComponent(edit_id)}`), cookies);
                const doc: any = (res.data as any)?.data;
                if (!res.ok || !doc) { Alert.alert('Error', 'Could not load the order.'); return; }
                if (doc.customer === NEW_CUSTOMER_PLACEHOLDER) {
                    // Saved for a customer not in ERP yet: show the typed name, not the placeholder.
                    setCustomer(null);
                    setCustomerQuery('');
                    setNewCustomer(doc.custom_new_customer || '');
                } else {
                    setCustomer({ name: doc.customer, customer_name: doc.customer_name || doc.customer } as Customer);
                    setCustomerQuery(doc.customer_name || doc.customer);
                    setNewCustomer('');
                }
                setNotes(doc.custom_notes || '');
                setOrderDate(doc.transaction_date || todayIso());
                setBrand(doc.items?.[0]?.brand || '');
                setInstructions(doc.special_instructions || '');
                setPoNo(doc.po_no || '');
                setExistingFiles((await getOrderFiles(edit_id, doc.attach)) || []);
                const loaded: Line[] = (doc.items || []).map((it: any, i: number) => ({
                    key: i + 1,
                    item: { item_code: it.item_code, item_name: it.item_name || it.item_code, stock_uom: it.uom || '' },
                    query: '',
                    results: [],
                    qty: String(it.qty || ''),
                }));
                setLines(loaded.length ? loaded : [{ key: 1, item: null, query: '', results: [], qty: '' }]);
                setNextKey(loaded.length + 1);
            } finally {
                setLoading(false);
            }
        })();
    }, [edit_id]);

    // ---- attachments: pick any number of images or PDFs
    // The same file picked twice (or already on the order) is attached only once.
    const addFiles = (files: Attachment[]) => {
        if (!files.length) return;
        const onOrder = new Set(existingFiles.map(f => f.fileName));
        const have = new Set(attachments.map(f => f.name));
        const skipped: string[] = [];
        const fresh = files.filter(f => {
            if (have.has(f.name) || onOrder.has(f.name)) { skipped.push(f.name); return false; }
            have.add(f.name);
            return true;
        });
        if (fresh.length) setAttachments(prev => [...prev, ...fresh]);
        if (skipped.length) Alert.alert('Already added', `${skipped.join(', ')} ${skipped.length === 1 ? 'is' : 'are'} already attached.`);
    };

    const pickImages = async () => {
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: true,
            quality: 0.8,
        });
        if (!result.canceled) {
            addFiles(result.assets.map(a => ({
                uri: a.uri,
                name: a.fileName || a.uri.split('/').pop() || 'image.jpg',
                type: a.mimeType || 'image/jpeg',
            })));
        }
    };

    const pickPdfs = async () => {
        const { getDocumentAsync } = await import('expo-document-picker');
        const result = await getDocumentAsync({ type: ['application/pdf', 'image/*'], multiple: true, copyToCacheDirectory: true });
        if (!result.canceled) {
            addFiles(result.assets.map(a => ({ uri: a.uri, name: a.name, type: a.mimeType || 'application/pdf' })));
        }
    };

    const removeAttachment = (index: number) => {
        setAttachments(prev => prev.filter((_, i) => i !== index));
    };

    // ---- reading the PO photo: suggests, never saves; only empty boxes are filled
    const [reading, setReading] = useState(false);
    const [readNote, setReadNote] = useState('');

    const readPo = async (f: Attachment) => {
        setReading(true);
        setReadNote('');
        try {
            const r = await team.readFile({ uri: f.uri, name: f.name, mimeType: f.type }, 'customer_po');
            if (!r.ok) { setReadNote(r.status === 404 ? 'Reading the PO is not available yet.' : r.error); return; }
            const d = r.data;
            const done: string[] = [];
            let more = '';
            if (!customer && !newCustomer.trim() && d.customers.length) {
                if (d.customers.length === 1) {
                    setCustomer({ name: d.customers[0].id, customer_name: d.customers[0].name } as Customer);
                    setCustomerQuery(d.customers[0].name);
                    done.push('Customer');
                } else {
                    setCustomerQuery(d.customers[0].name); // lists the close matches to pick from
                    more = ' Several customers match the PO: pick the right one.';
                }
            }
            if (!poNo.trim() && d.fields.po_no) { setPoNo(d.fields.po_no); done.push('PO number'); }
            if (d.fields.po_date && orderDate === todayIso()) { setOrderDate(d.fields.po_date); done.push('Date'); }
            const blank = lines.every(l => !l.item && !l.query.trim() && !l.qty.trim());
            if (blank && d.lines.length) {
                setLines(d.lines.map((x, i) => ({ key: i + 1, item: null, query: x.text, results: [], qty: x.qty ? String(x.qty) : '' })));
                setNextKey(d.lines.length + 1);
                done.push(`${d.lines.length} item line${d.lines.length === 1 ? '' : 's'}`);
                more += ' Choose the brand, then pick the matching item on each line.';
            }
            const said = done.length ? `Read from the PO: ${done.join(', ')}. Check them before saving.` : 'Nothing could be read from this PO.';
            setReadNote(`${said}${more} ${d.note}`.trim());
        } finally {
            setReading(false);
        }
    };

    /** Camera with crop, attach the photo, and read it. */
    const scanPo = async () => {
        try {
            const p = await takePhoto();
            if (!p) return;
            const file = { uri: p.uri, name: p.name || p.uri.split('/').pop() || 'po.jpg', type: p.mimeType || 'image/jpeg' };
            addFiles([file]);
            await readPo(file);
        } catch (e: any) {
            Alert.alert('Scan PO', `Could not scan: ${e?.message || e}`);
        }
    };

    // ---- item lines
    const patchLine = (key: number, patch: Partial<Line>) =>
        setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));

    const addLine = () => {
        setLines(ls => [...ls, { key: nextKey, item: null, query: '', results: [], qty: '' }]);
        setNextKey(k => k + 1);
    };

    const removeLine = (key: number) => setLines(ls => (ls.length > 1 ? ls.filter(l => l.key !== key) : ls));

    // Item search for each line, limited to the order's brand
    useEffect(() => {
        lines.forEach(l => {
            const q = l.query.trim();
            if (!brand || l.item || q.length < 2) return;
            const h = setTimeout(async () => {
                const results = await searchItemsByBrand(brand, q);
                setLines(ls => ls.map(x => (x.key === l.key && x.query.trim() === q ? { ...x, results } : x)));
            }, 300);
            return () => clearTimeout(h);
        });
        // The search re-runs when the brand, a query or a chosen item changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [brand, lines.map(l => `${l.key}|${l.query}|${l.item?.item_code || ''}`).join(',')]);

    // ---- save
    const handleSave = async () => {
        const newName = newCustomer.trim();
        if (!customer && newName.length < 2) { Alert.alert('Customer', 'Choose the customer, or type the new customer\'s name.'); return; }
        const filled = lines.filter(l => l.item);
        if (filled.some(l => !(Number(l.qty) > 0))) { Alert.alert('Quantity', 'Enter a quantity greater than zero for every item.'); return; }

        setSaving(true);
        try {
            const cookies = await SecureStore.getItemAsync('session_cookies');
            const items = filled.map(l => ({
                item_code: l.item!.item_code,
                item_name: l.item!.item_name,
                description: l.item!.item_name,
                qty: Number(l.qty),
                brand,
            }));
            const payload: any = {
                // A customer not in ERP yet is saved against the placeholder customer, with the typed name below.
                customer: customer ? customer.name : NEW_CUSTOMER_PLACEHOLDER,
                // Always sent, so picking a real customer on an edit clears an earlier new-customer name.
                custom_new_customer: customer ? '' : newName,
                custom_notes: notes.trim(),
                transaction_date: orderDate,
                // ERP asks for a delivery date; the app sets it one week after the order date.
                delivery_date: addDaysIso(orderDate, 7),
                company: 'White & Co.',
                // The Sales Order's own Special Instructions field.
                special_instructions: instructions.trim(),
                // The customer's PO number: how My Orders finds this order's invoice from Tally.
                po_no: poNo.trim(),
                items,
            };
            // A order with no items still saves: zero totals, as the ERP quotation needs.
            if (items.length === 0) {
                Object.assign(payload, { total: 0, net_total: 0, grand_total: 0, base_total: 0, base_net_total: 0, base_grand_total: 0, rounded_total: 0, base_rounded_total: 0, total_taxes_and_charges: 0, base_total_taxes_and_charges: 0 });
            }

            const url = edit_id ? apiUrl(`/api/resource/Sales Order/${encodeURIComponent(edit_id)}`) : apiUrl('/api/resource/Sales Order');
            const res = edit_id ? await apiPut(url, payload, cookies) : await apiPost(url, payload, cookies);
            const name: string | undefined = (res.data as any)?.data?.name;
            if (!res.ok || !name) {
                Alert.alert('Not saved', serverText(res.data) || 'ERP did not accept the order.');
                return;
            }

            // Attach every chosen file to the saved order
            const failed: string[] = [];
            for (const f of attachments) {
                const up: any = await uploadFile(apiUrl('/api/method/upload_file'), f, cookies, { doctype: 'Sales Order', docname: name });
                if (!up.ok) { failed.push(f.name); continue; }
                // SmartOps reads the PO copy (OCR) and keeps what it says against this order.
                const url = up.data?.message?.file_url;
                if (url) readAttachment('Sales Order', name, url);
            }
            const fileNote = failed.length ? `\nThese files were not attached: ${failed.join(', ')}` : '';
            Alert.alert('Saved in ERP', `Customer Purchase Order ${name} was saved.${fileNote}`, [{ text: 'OK', onPress: () => router.back() }]);
        } catch {
            Alert.alert('Not saved', 'Something went wrong while saving. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const field = [styles.input, { color: colors.text, backgroundColor: colors.background, borderColor: colors.border }];

    return (
        <KeyboardAvoidingView behavior="padding" style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title={edit_id ? 'Edit Customer PO' : 'New Customer PO'}
                subtitle="Saved as a Sales Order in ERPNext"
                align="left"
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/sales-orders'))}
            />

            {loading ? (
                <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
            ) : (
                <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 320 + insets.bottom }]} keyboardShouldPersistTaps="handled">
                    {/* 1. Customer */}
                    <SectionCard number={1} title="Customer">
                        {customer ? (
                            <TouchableOpacity style={[styles.selected, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]} onPress={() => { setCustomer(null); setCustomerQuery(''); }}>
                                <Text style={[styles.selectedText, { color: colors.primaryVariant }]}>{customer.customer_name || customer.name}</Text>
                                <Ionicons name="close-circle" size={18} color={colors.primary} />
                            </TouchableOpacity>
                        ) : (
                            <>
                                <TextInput style={field} placeholder="Search customer" placeholderTextColor={colors.textSecondary} value={customerQuery} onChangeText={setCustomerQuery} />
                                {customerResults.map(c => (
                                    <TouchableOpacity key={c.name} style={[styles.resultRow, { borderBottomColor: colors.border }]} onPress={() => { setCustomer(c); setCustomerResults([]); setNewCustomer(''); }}>
                                        <Text style={[styles.resultText, { color: colors.text }]}>{c.customer_name || c.name}</Text>
                                    </TouchableOpacity>
                                ))}
                                {/* Not in the list yet: type the name instead of picking. */}
                                <Text style={[styles.sub, { color: colors.textSecondary }]}>New customer (not in ERP yet)</Text>
                                <TextInput
                                    style={field}
                                    placeholder="Type the new customer's name"
                                    placeholderTextColor={colors.textSecondary}
                                    value={newCustomer}
                                    onChangeText={setNewCustomer}
                                    autoCapitalize="words"
                                    maxLength={140}
                                />
                                {newCustomer.trim().length >= 2 ? (
                                    <Text style={[styles.hint, { color: colors.textSecondary }]}>
                                        Saved under "New customer"; the office creates the customer in ERP.
                                    </Text>
                                ) : null}
                            </>
                        )}
                    </SectionCard>

                    {/* 2. Attachments */}
                    <SectionCard number={2} title="Attachments" subtitle="Customer's PO copy">
                        {existingFiles.length ? (
                            <Text style={[styles.hint, { color: colors.textSecondary }]}>
                                Already on this order ({existingFiles.length}): {existingFiles.map(f => f.fileName).join(', ')}
                            </Text>
                        ) : null}
                        {attachments.length ? (
                            <Text style={[styles.hint, { color: colors.textSecondary }]}>
                                {attachments.length} new file{attachments.length === 1 ? '' : 's'} to attach
                            </Text>
                        ) : null}
                        {attachments.map((f, i) => (
                            <View key={`${f.uri}-${i}`} style={[styles.fileRow, { borderColor: colors.border }]}>
                                <View style={[styles.fileTile, { backgroundColor: colors.primary }]}>
                                    <Ionicons name={f.type.includes('pdf') ? 'document-text-outline' : 'image-outline'} size={16} color="#FFF" />
                                </View>
                                <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>{f.name}</Text>
                                {!reading && (
                                    <TouchableOpacity onPress={() => readPo(f)} hitSlop={8}>
                                        <Text style={[styles.addText, { color: colors.primary }]}>Read</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity onPress={() => removeAttachment(i)} hitSlop={8}>
                                    <Ionicons name="close-circle" size={20} color={colors.danger} />
                                </TouchableOpacity>
                            </View>
                        ))}
                        <TouchableOpacity style={[styles.addBox, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]} onPress={scanPo} disabled={reading}>
                            {reading
                                ? <ActivityIndicator color={colors.primary} />
                                : <Ionicons name="scan-outline" size={18} color={colors.primary} />}
                            <Text style={[styles.addText, { color: colors.primary }]}>{reading ? 'Reading the PO…' : 'Scan PO: take a photo and fill the form'}</Text>
                        </TouchableOpacity>
                        {readNote ? <Text style={[styles.hint, { color: colors.textSecondary }]}>{readNote}</Text> : null}
                        <View style={styles.row}>
                            <TouchableOpacity style={[styles.addBox, { borderColor: colors.primary }]} onPress={pickImages}>
                                <Ionicons name="image-outline" size={18} color={colors.primary} />
                                <Text style={[styles.addText, { color: colors.primary }]}>Add image</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[styles.addBox, { borderColor: colors.primary }]} onPress={pickPdfs}>
                                <Ionicons name="document-outline" size={18} color={colors.primary} />
                                <Text style={[styles.addText, { color: colors.primary }]}>Add PDF</Text>
                            </TouchableOpacity>
                        </View>
                    </SectionCard>

                    {/* 3. Customer PO number and date */}
                    <SectionCard number={3} title="Customer PO No & date">
                        <TextInput
                            style={field}
                            placeholder="Customer's PO number (as on their PO)"
                            placeholderTextColor={colors.textSecondary}
                            value={poNo}
                            onChangeText={setPoNo}
                            autoCapitalize="characters"
                        />
                        <Text style={[styles.hint, { color: colors.textSecondary, marginTop: -4 }]}>
                            Used to track this order to its invoice in My Orders.
                        </Text>
                        <Pressable style={[styles.dateBox, { borderColor: colors.border, backgroundColor: colors.background }]} onPress={() => setShowDate(true)}>
                            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
                            <Text style={[styles.dateText, { color: colors.text }]}>{dmy(orderDate)}</Text>
                        </Pressable>
                        {showDate && (
                            <DateTimePicker
                                value={new Date(`${orderDate}T00:00:00`)}
                                mode="date"
                                display="default"
                                onChange={(_e, selected) => {
                                    setShowDate(false);
                                    if (selected) setOrderDate(todayIsoFrom(selected));
                                }}
                            />
                        )}
                    </SectionCard>

                    {/* 4. Special Instruction */}
                    <SectionCard number={4} title="Special Instruction" subtitle="Optional">
                        <TextInput
                            style={[...field, styles.longText]}
                            placeholder="Anything the order desk should know (optional)"
                            placeholderTextColor={colors.textSecondary}
                            value={instructions}
                            onChangeText={setInstructions}
                            multiline
                            textAlignVertical="top"
                        />
                    </SectionCard>

                    {/* 5. Notes */}
                    <SectionCard number={5} title="Notes" subtitle="Optional">
                        <TextInput
                            style={[...field, styles.longText]}
                            placeholder="Any other note for this order (optional)"
                            placeholderTextColor={colors.textSecondary}
                            value={notes}
                            onChangeText={setNotes}
                            multiline
                            textAlignVertical="top"
                        />
                    </SectionCard>

                    {/* 6. Items */}
                    <SectionCard number={6} title="Items" subtitle="One brand for all items">
                        <Text style={[styles.sub, { color: colors.textSecondary }]}>Brand (for all items)</Text>
                        <TouchableOpacity
                            style={[styles.selected, { borderColor: colors.border, backgroundColor: colors.surface }]}
                            onPress={() => setBrandOpen(v => !v)}
                        >
                            <Text style={[styles.selectedText, { color: brand ? colors.text : colors.textSecondary }]}>{brand || 'Select brand'}</Text>
                            <Ionicons name={brandOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                        {brandOpen && (
                            <ScrollView style={[styles.dropdown, { borderColor: colors.border, backgroundColor: colors.surface }]} nestedScrollEnabled>
                                {brands.map(b => (
                                    <TouchableOpacity
                                        key={b}
                                        style={[styles.resultRow, { borderBottomColor: colors.border, paddingHorizontal: 12 }]}
                                        onPress={() => {
                                            if (b !== brand) setLines(ls => ls.map(x => ({ ...x, item: null, query: '', results: [] })));
                                            setBrand(b);
                                            setBrandOpen(false);
                                        }}
                                    >
                                        <Text style={[styles.resultText, { color: colors.text }]}>{b}</Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        )}
                        {lines.map((l, idx) => (
                            <View key={l.key} style={[styles.lineBox, { borderColor: colors.border }]}>
                                <View style={styles.lineHead}>
                                    <Text style={[styles.lineTitle, { color: colors.text }]}>Item {idx + 1}</Text>
                                    {lines.length > 1 && (
                                        <TouchableOpacity onPress={() => removeLine(l.key)} hitSlop={8}>
                                            <Text style={{ color: colors.danger, fontFamily: manrope('w800'), fontSize: 12 }}>Remove</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>

                                {brand ? (
                                    <>
                                        <Text style={[styles.sub, { color: colors.textSecondary }]}>Item name</Text>
                                        {l.item ? (
                                            <TouchableOpacity style={[styles.selected, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]} onPress={() => patchLine(l.key, { item: null, query: '', results: [] })}>
                                                <Text style={[styles.selectedText, { color: colors.primaryVariant }]}>{l.item.item_name}</Text>
                                                <Ionicons name="close-circle" size={18} color={colors.primary} />
                                            </TouchableOpacity>
                                        ) : (
                                            <>
                                                <TextInput style={field} placeholder="Search item name (2+ letters)" placeholderTextColor={colors.textSecondary} value={l.query} onChangeText={query => patchLine(l.key, { query, results: [] })} />
                                                {l.results.map(it => (
                                                    <TouchableOpacity key={it.item_code} style={[styles.resultRow, { borderBottomColor: colors.border }]} onPress={() => patchLine(l.key, { item: it, results: [], query: '' })}>
                                                        <Text style={[styles.resultText, { color: colors.text }]}>{it.item_name}</Text>
                                                        <Text style={[styles.hint, { color: colors.textSecondary }]}>{it.item_code}</Text>
                                                    </TouchableOpacity>
                                                ))}
                                            </>
                                        )}
                                    </>
                                ) : null}

                                <Text style={[styles.sub, { color: colors.textSecondary }]}>Quantity</Text>
                                <TextInput style={field} value={l.qty} onChangeText={qty => patchLine(l.key, { qty })} keyboardType="decimal-pad" placeholder="Enter quantity" placeholderTextColor={colors.textSecondary} />
                            </View>
                        ))}
                        <TouchableOpacity style={[styles.addItemBtn, { borderColor: colors.primary }]} onPress={addLine}>
                            <Ionicons name="add" size={18} color={colors.primary} />
                            <Text style={[styles.addText, { color: colors.primary }]}>Add item</Text>
                        </TouchableOpacity>
                    </SectionCard>

                    <TouchableOpacity style={[styles.saveWide, { backgroundColor: colors.primary }]} onPress={handleSave} disabled={saving}>
                        {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveWideText}>{edit_id ? 'Update order' : 'Save order in ERP'}</Text>}
                    </TouchableOpacity>
                </ScrollView>
            )}
        </KeyboardAvoidingView>
    );
}

/** yyyy-mm-dd plus a number of days. */
function addDaysIso(iso: string, days: number) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function todayIsoFrom(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The message ERP sends back with a failed save. */
function serverText(data: any): string {
    try {
        if (data?._server_messages) {
            const list: string[] = JSON.parse(data._server_messages);
            return list.map(m => { try { return JSON.parse(m).message; } catch { return m; } }).join(' ').replace(/<[^>]+>/g, '').slice(0, 300);
        }
        if (data?.exception) return String(data.exception).split('\n').pop()!.slice(0, 300);
    } catch { /* fall through */ }
    return '';
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    pad: { padding: 16, gap: 12 },
    saveBtn: { minWidth: 44, height: 40, paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: 'rgba(255,255,255,0.2)', justifyContent: 'center', alignItems: 'center' },
    saveText: { fontFamily: manrope('w800'), fontSize: 14, color: '#FFF' },
    sub: { fontSize: 12, fontFamily: manrope('w700'), marginTop: 6 },
    hint: { fontSize: 12, fontFamily: manrope('w600') },
    longText: { minHeight: 110 },
    input: { borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, borderWidth: 1 },
    selected: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 12 },
    selectedText: { fontSize: 14, fontFamily: manrope('w700'), flex: 1 },
    resultRow: { paddingVertical: 10, borderBottomWidth: 1, gap: 2 },
    resultText: { fontSize: 14, fontFamily: manrope('w600') },
    row: { flexDirection: 'row', gap: 10 },
    addBox: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: Radius.md, paddingVertical: 12 },
    addText: { fontSize: 14, fontFamily: manrope('w800') },
    fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 10, paddingVertical: 8 },
    fileTile: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    fileName: { flex: 1, fontSize: 13, fontFamily: manrope('w600') },
    dateBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 12 },
    dateText: { fontSize: 15, fontFamily: manrope('w700') },
    lineBox: { borderWidth: 1, borderRadius: Radius.md, padding: 10, gap: 6, marginTop: 6 },
    lineHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    lineTitle: { fontSize: 14, fontFamily: manrope('w800') },
    dropdown: { maxHeight: 220, borderWidth: 1, borderRadius: Radius.md },
    addItemBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: Radius.md, paddingVertical: 12, marginTop: 6 },
    saveWide: { borderRadius: 16, height: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, shadowColor: '#E4572E', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
    saveWideText: { color: '#FFF', fontSize: 16, fontFamily: manrope('w800') },
});
