/**
 * "Log a follow-up": what happened when this customer was chased -- they promised to pay by a
 * date, they dispute a bill, nobody answered. The reminder itself is sent outside SmartOps, so
 * this is the only record that the customer was chased. It never changes what is owed.
 */

import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';

import { dmy } from '@/components/orders/format';
import { Sheet } from '@/components/team/Sheet';
import { Colors, Radius, manrope } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { addFollowUp, CHANNEL_LABELS, Channel, FollowUps, Outcome, OUTCOME_LABELS } from '@/services/creditApi';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function FollowUpSheet({ customer, name, bills, disputed, onSaved, onClose }: {
    customer: string;
    name: string;
    /** The customer's open bills, to say which one a promise or a dispute is about. */
    bills: { invoice: string; label: string }[];
    /** A dispute is open: "Dispute settled" can be logged. */
    disputed: boolean;
    onSaved: (all: FollowUps) => void;
    onClose: () => void;
}) {
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const [outcome, setOutcome] = useState<Outcome>('chased');
    const [channel, setChannel] = useState<Channel>('');
    const [note, setNote] = useState('');
    const [date, setDate] = useState('');
    const [showDate, setShowDate] = useState(false);
    const [amount, setAmount] = useState('');
    const [picked, setPicked] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);

    const outcomes = (Object.keys(OUTCOME_LABELS) as Outcome[]).filter(o => o !== 'resolved' || disputed);
    const field = [styles.input, { color: colors.text, backgroundColor: colors.background, borderColor: colors.border }];
    const label = (t: string) => <Text style={[styles.label, { color: colors.textSecondary }]}>{t}</Text>;

    const missing = outcome === 'promised' && !date ? 'Pick the date they promised to pay by'
        : outcome === 'disputed' && !note.trim() ? 'Say what they dispute'
        : outcome === 'promised' && amount && !(Number(amount) > 0) ? 'The amount must be a number'
        : '';

    const save = async () => {
        if (missing) return;
        setSaving(true);
        const r = await addFollowUp(customer, {
            outcome, channel, note: note.trim(), invoices: picked,
            promised_date: outcome === 'promised' ? date : null,
            promised_amount: outcome === 'promised' && amount ? Number(amount) : null,
        });
        setSaving(false);
        if (!r.ok) { Alert.alert('Not saved', r.error); return; }
        onSaved(r.data);
    };

    return (
        <Sheet visible title="Log a follow-up" subtitle={name} onClose={onClose}>
            {label('What happened')}
            <View style={styles.chips}>
                {outcomes.map(o => {
                    const on = o === outcome;
                    return (
                        <TouchableOpacity key={o} onPress={() => setOutcome(o)} activeOpacity={0.8}
                            style={[styles.chip, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.surface }]}>
                            <Text style={[styles.chipText, { color: on ? '#FFF' : colors.text }]}>{OUTCOME_LABELS[o]}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {label('How (optional)')}
            <View style={styles.chips}>
                {(Object.keys(CHANNEL_LABELS) as Exclude<Channel, ''>[]).map(c => {
                    const on = c === channel;
                    return (
                        <TouchableOpacity key={c} onPress={() => setChannel(on ? '' : c)} activeOpacity={0.8}
                            style={[styles.chip, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}>
                            <Text style={[styles.chipText, { color: on ? colors.primaryVariant : colors.text }]}>{CHANNEL_LABELS[c]}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {outcome === 'promised' && (
                <>
                    {label('Promised to pay by *')}
                    {Platform.OS === 'web' ? (
                        <TextInput style={field} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" placeholderTextColor={colors.placeholder} />
                    ) : (
                        <Pressable onPress={() => setShowDate(true)} style={[...field, styles.dateBox]}>
                            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
                            <Text style={{ color: date ? colors.text : colors.placeholder, fontSize: 15 }}>{date ? dmy(date) : 'Pick a date'}</Text>
                        </Pressable>
                    )}
                    {showDate && (
                        <DateTimePicker value={date ? new Date(`${date}T00:00:00`) : new Date()} mode="date" display="default"
                            onChange={(_e, d) => { setShowDate(false); if (d) setDate(iso(d)); }} />
                    )}
                    {label('Amount promised (optional)')}
                    <TextInput style={field} value={amount} onChangeText={setAmount} keyboardType="decimal-pad"
                        placeholder="₹" placeholderTextColor={colors.placeholder} />
                </>
            )}

            {bills.length > 0 && outcome !== 'resolved' && (
                <>
                    {label('About which bills (optional: none means the whole account)')}
                    <View style={styles.chips}>
                        {bills.map(b => {
                            const on = picked.includes(b.invoice);
                            return (
                                <TouchableOpacity key={b.invoice} activeOpacity={0.8}
                                    onPress={() => setPicked(p => (on ? p.filter(x => x !== b.invoice) : [...p, b.invoice]))}
                                    style={[styles.chip, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}>
                                    <Text style={[styles.chipText, { color: on ? colors.primaryVariant : colors.text }]}>{b.label}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </>
            )}

            {label(outcome === 'disputed' ? 'What they dispute *' : 'Note (optional)')}
            <TextInput style={[...field, styles.long]} value={note} onChangeText={setNote} multiline textAlignVertical="top"
                placeholder={outcome === 'disputed' ? 'e.g. says the rate is wrong on bill 1764' : 'What they said'}
                placeholderTextColor={colors.placeholder} maxLength={1000} />

            <TouchableOpacity disabled={!!missing || saving} onPress={save} activeOpacity={0.85}
                style={[styles.save, { backgroundColor: missing ? colors.surfaceVariant : colors.primary }]}>
                {saving ? <ActivityIndicator color="#FFF" />
                    : <Text style={[styles.saveText, !!missing && { color: colors.textSecondary }]}>{missing || 'Save'}</Text>}
            </TouchableOpacity>
        </Sheet>
    );
}

const styles = StyleSheet.create({
    label: { fontSize: 11, fontFamily: manrope('w800'), textTransform: 'uppercase', letterSpacing: 0.66 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 8 },
    chipText: { fontSize: 12.5, fontFamily: manrope('w700') },
    input: { borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, minHeight: 46 },
    dateBox: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    long: { minHeight: 80 },
    save: { borderRadius: 16, height: 52, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    saveText: { color: '#FFF', fontSize: 15, fontFamily: manrope('w800') },
});
