import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

/** Small shared UI pieces, matching the look of the field-test screen. Plain StyleSheet for now. */

export const colors = {
  page: '#F7F8FA',
  text: '#14202E',
  body: '#4A5361',
  label: '#5D6776',
  muted: '#8A93A0',
  border: '#E6E9EE',
  primary: '#1F4E79',
  danger: '#B42318',
  warning: '#A15C00',
  success: '#1C7C3A',
};

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

export function Row({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' | 'warn' }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text
        style={[
          styles.rowValue,
          tone === 'good' && { color: colors.success },
          tone === 'bad' && { color: colors.danger },
          tone === 'warn' && { color: colors.warning },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function Field(
  props: { label: string; value: string; onChange: (v: string) => void; error?: string | null; hint?: string } & Omit<
    TextInputProps,
    'value' | 'onChangeText' | 'onChange' | 'style'
  >,
) {
  const { label, value, onChange, error, hint, editable = true, multiline, ...rest } = props;
  return (
    <View style={styles.field}>
      <Text style={styles.rowLabel}>{label}</Text>
      <TextInput
        {...rest}
        accessibilityLabel={label}
        style={[styles.input, multiline && styles.multiline, !editable && styles.inputDisabled, error && styles.inputError]}
        value={value}
        onChangeText={onChange}
        editable={editable}
        multiline={multiline}
        placeholderTextColor={colors.muted}
      />
      {hint && !error ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'link';

export function Button(props: { label: string; onPress: () => void; kind?: ButtonKind; disabled?: boolean }) {
  const kind = props.kind ?? 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [styles.button, styles[kind], pressed && styles.pressed, props.disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, kind !== 'primary' && kind !== 'danger' && styles.buttonTextDark]}>{props.label}</Text>
    </Pressable>
  );
}

export function Choice<T extends string>(props: {
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.choices}>
      {props.options.map((o) => {
        const selected = o.value === props.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => props.onChange(o.value)}
            style={[styles.choice, selected && styles.choiceSelected]}
          >
            <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'bad' }) {
  return (
    <View style={[styles.notice, tone === 'warn' && styles.noticeWarn, tone === 'bad' && styles.noticeBad]}>
      <Text style={styles.noticeText}>{children}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  page: { padding: 16, gap: 12, paddingBottom: 48 },
  intro: { color: colors.body, fontSize: 14, lineHeight: 20 },
  body: { color: colors.body, fontSize: 14, lineHeight: 20 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.border },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { color: colors.label, fontSize: 14 },
  rowValue: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  muted: { color: colors.muted, fontSize: 13 },
  hint: { color: colors.muted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 13 },
  field: { gap: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#D3D8E0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: '#FFFFFF',
  },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  inputDisabled: { backgroundColor: '#F1F3F6', color: colors.muted },
  inputError: { borderColor: colors.danger },
  buttonRow: { flexDirection: 'row', gap: 10 },
  button: { flexGrow: 1, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center' },
  primary: { backgroundColor: colors.primary },
  danger: { backgroundColor: colors.danger },
  secondary: { backgroundColor: '#EEF2F7' },
  link: { backgroundColor: 'transparent', paddingVertical: 6 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
  buttonTextDark: { color: colors.primary },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderColor: '#D3D8E0', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
  choiceSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  choiceText: { color: colors.text, fontSize: 14 },
  choiceTextSelected: { color: '#FFFFFF', fontWeight: '600' },
  notice: { backgroundColor: '#EAF1F8', borderRadius: 10, padding: 12 },
  noticeWarn: { backgroundColor: '#FFF4E5' },
  noticeBad: { backgroundColor: '#FDECEA' },
  noticeText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  mockBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF4E5',
    color: colors.warning,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
});

/** Message for an unknown thrown value. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
