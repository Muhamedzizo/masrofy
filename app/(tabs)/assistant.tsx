import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DEFAULT_CATEGORIES, type ExpenseCategory } from "@/lib/categories";
import { buildAssistantSummary } from "@/lib/assistant-context";
import { createExpenseId, listExpenses, saveExpense } from "@/lib/expense-db";
import type { Expense } from "@/lib/expense-db";
import { formatDate, formatPiasters, parseAmountToPiasters } from "@/lib/money";
import { DEFAULT_PAYMENT_METHODS, loadExpenseCategories, loadPaymentMethods } from "@/lib/personalization";
import type { PaymentMethod } from "@/lib/personalization";
import { trpc } from "@/lib/trpc";

const C = {
  paper: "#F7F5EF", green: "#0F766E", ink: "#182423", muted: "#77817C",
  line: "#E8E5DC", white: "#FFFFFF", mint: "#E6F1EE", coral: "#C65F47",
};
const CHAT_KEY = "masrofy.assistant.messages.v1";

type ChatMessage = { id: string; role: "user" | "assistant"; content: string };
type ExpenseDraft = {
  amountText: string;
  occurredAtText: string;
  description: string;
  categoryId: string;
  paymentSource: string;
};

function localDateText(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function parseLocalDateText(text: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, year, month, day, hour = "00", minute = "00"] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  if (
    date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day) || Number(hour) > 23 || Number(minute) > 59
  ) return null;
  return date.getTime();
}

function newId() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export default function AssistantScreen() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [categories, setCategories] = useState<ExpenseCategory[]>(DEFAULT_CATEGORIES);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(DEFAULT_PAYMENT_METHODS);
  const [draft, setDraft] = useState<ExpenseDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<ScrollView>(null);
  const ask = trpc.assistant.ask.useMutation();

  const loadLocalData = useCallback(async () => {
    const [nextCategories, nextMethods] = await Promise.all([
      loadExpenseCategories(), loadPaymentMethods(),
    ]);
    setCategories(nextCategories);
    setPaymentMethods(nextMethods);
  }, []);

  useFocusEffect(useCallback(() => {
    void loadLocalData();
    void AsyncStorage.getItem(CHAT_KEY).then((stored) => {
      if (!stored) return;
      try {
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setMessages(parsed.filter((item): item is ChatMessage =>
            !!item && typeof item === "object" &&
            ((item as ChatMessage).role === "user" || (item as ChatMessage).role === "assistant") &&
            typeof (item as ChatMessage).content === "string" && typeof (item as ChatMessage).id === "string",
          ).slice(-30));
        }
      } catch {
        void AsyncStorage.removeItem(CHAT_KEY);
      }
    });
  }, [loadLocalData]));

  const persistMessages = async (next: ChatMessage[]) => {
    const bounded = next.slice(-30);
    setMessages(bounded);
    await AsyncStorage.setItem(CHAT_KEY, JSON.stringify(bounded));
  };

  const send = async (suggestion?: string) => {
    const message = (suggestion ?? input).trim();
    if (!message || loading) return;
    setError("");
    setInput("");
    setDraft(null);
    setLoading(true);
    const userMessage: ChatMessage = { id: newId(), role: "user", content: message };
    const withUser = [...messages, userMessage].slice(-30);
    setMessages(withUser);
    try {
      const currentExpenses = await listExpenses();
      const summary = buildAssistantSummary(currentExpenses, categories, paymentMethods);
      const result = await ask.mutateAsync({
        message,
        history: messages.slice(-8).map(({ role, content }) => ({ role, content })),
        localNow: new Date().toISOString(),
        summary,
        categories: categories.map(({ id, label }) => ({ id, label })),
        paymentMethods: paymentMethods.map(({ id, label }) => ({ id, label })),
      });
      const replyMessage: ChatMessage = { id: newId(), role: "assistant", content: result.reply };
      await persistMessages([...withUser, replyMessage]);
      if (result.intent === "expense" && result.expense) {
        const occurredAt = new Date(result.expense.occurredAt);
        setDraft({
          amountText: (result.expense.amountPiasters / 100).toFixed(2),
          occurredAtText: localDateText(occurredAt),
          description: result.expense.description,
          categoryId: result.expense.categoryId ?? "",
          paymentSource: result.expense.paymentSource ?? "",
        });
      }
    } catch (requestError) {
      const trpcError = requestError as { data?: { code?: string }; message?: string };
      const help = trpcError.data?.code === "UNAUTHORIZED"
        ? "المساعد يحتاج تسجيل الدخول أولًا. سجّل دخولك ثم جرّب مرة أخرى."
        : trpcError.message?.includes("تعذر على المساعد")
          ? trpcError.message
          : "ما قدرناش نوصل للمساعد. تأكد من الإنترنت وحاول مرة أخرى.";
      setError(help);
      await persistMessages(withUser);
    } finally {
      setLoading(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const confirmDraft = async () => {
    if (!draft) return;
    const amountPiasters = parseAmountToPiasters(draft.amountText);
    const occurredAt = parseLocalDateText(draft.occurredAtText);
    if (!amountPiasters || !occurredAt || !draft.categoryId || !draft.paymentSource) {
      setError("راجع المبلغ والتاريخ واختار الفئة وطريقة الدفع قبل التأكيد.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const expense: Expense = {
        id: createExpenseId(), amountPiasters, occurredAt, source: draft.paymentSource,
        direction: "outgoing", description: draft.description.trim() || "مصروف",
        categoryId: draft.categoryId, status: "confirmed", origin: "manual",
      };
      await saveExpense(expense);
      setDraft(null);
      await loadLocalData();
      const confirmedMessage: ChatMessage = {
        id: newId(), role: "assistant",
        content: `اتسجّل المصروف: ${formatPiasters(amountPiasters)} — ${expense.description}، ${formatDate(occurredAt, true)}.`,
      };
      await persistMessages([...messages, confirmedMessage]);
    } catch {
      setError("تعذر حفظ المصروف على هذا الجهاز. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  const clearChat = async () => {
    await AsyncStorage.removeItem(CHAT_KEY);
    setMessages([]);
    setDraft(null);
    setError("");
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={s.header}>
        <View style={s.headerIcon}><Ionicons name="sparkles" size={20} color={C.green} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>مساعد مصروفي</Text>
          <Text style={s.subtitle}>اسأل عن مصروفاتك أو اكتب عملية جديدة</Text>
        </View>
        <TouchableOpacity onPress={() => void clearChat()} style={s.clearButton} accessibilityLabel="مسح المحادثة">
          <Ionicons name="trash-outline" size={18} color={C.muted} />
        </TouchableOpacity>
      </View>
      <View style={s.privacyNote}>
        <Ionicons name="lock-closed-outline" size={15} color={C.green} />
        <Text style={s.privacyText}>سؤالك وآخر 8 رسائل من المحادثة ومسميات الفئات وطرق الدفع تُرسل للذكاء الاصطناعي. سجل العمليات يبقى على هاتفك؛ التقارير ترسل ملخصًا مجمّعًا فقط.</Text>
      </View>
      <ScrollView ref={scrollRef} contentContainerStyle={s.chatContent} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
        {messages.length === 0 ? (
          <View style={s.welcome}>
            <View style={s.welcomeIcon}><Ionicons name="chatbubble-ellipses-outline" size={28} color={C.green} /></View>
            <Text style={s.welcomeTitle}>أقدر أساعدك في إيه؟</Text>
            <Text style={s.welcomeText}>اسأل عن إجمالي مصروفاتك، أو اكتب مصروفًا وسأجهز لك مسودة تراجعها قبل الحفظ.</Text>
            <View style={s.suggestions}>
              {["صرفت كام الشهر ده؟", "أكتر فئة بصرف عليها إيه؟", "صرفت 150 جنيه غدا كاش النهارده"].map((suggestion) => (
                <TouchableOpacity key={suggestion} style={s.suggestion} onPress={() => void send(suggestion)} disabled={loading}>
                  <Text style={s.suggestionText}>{suggestion}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : messages.map((message) => (
          <View key={message.id} style={[s.messageRow, message.role === "user" ? s.userRow : s.assistantRow]}>
            {message.role === "assistant" ? <Ionicons name="sparkles" size={15} color={C.green} style={s.messageMark} /> : null}
            <View style={[s.bubble, message.role === "user" ? s.userBubble : s.assistantBubble]}>
              <Text style={[s.messageText, message.role === "user" && s.userMessageText]}>{message.content}</Text>
            </View>
          </View>
        ))}
        {loading ? <View style={[s.messageRow, s.assistantRow]}><ActivityIndicator color={C.green} /><Text style={s.loadingText}>بفكر في سؤالك…</Text></View> : null}
        {draft ? (
          <View style={s.draftCard}>
            <View style={s.draftHead}>
              <View style={s.draftIcon}><Ionicons name="receipt-outline" size={17} color={C.green} /></View>
              <View style={{ flex: 1 }}><Text style={s.draftTitle}>راجع المصروف قبل تسجيله</Text><Text style={s.draftHint}>لن يُحفظ إلا بعد ضغطك على تأكيد التسجيل</Text></View>
            </View>
            <Text style={s.fieldLabel}>المبلغ بالجنيه</Text>
            <TextInput value={draft.amountText} onChangeText={(value) => setDraft({ ...draft, amountText: value })} keyboardType="decimal-pad" style={s.fieldInput} textAlign="right" />
            <Text style={s.fieldLabel}>الوصف</Text>
            <TextInput value={draft.description} onChangeText={(value) => setDraft({ ...draft, description: value })} style={s.fieldInput} textAlign="right" />
            <Text style={s.fieldLabel}>التاريخ والوقت — سنة-شهر-يوم ساعة:دقيقة</Text>
            <TextInput value={draft.occurredAtText} onChangeText={(value) => setDraft({ ...draft, occurredAtText: value })} style={s.fieldInput} textAlign="right" />
            <Text style={s.fieldLabel}>الفئة</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.optionRow}>
              {categories.map((category) => <TouchableOpacity key={category.id} onPress={() => setDraft({ ...draft, categoryId: category.id })} style={[s.choice, draft.categoryId === category.id && s.choiceOn]}><Text style={[s.choiceText, draft.categoryId === category.id && s.choiceTextOn]}>{category.label}</Text></TouchableOpacity>)}
            </ScrollView>
            <Text style={s.fieldLabel}>طريقة الدفع</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.optionRow}>
              {paymentMethods.map((method) => <TouchableOpacity key={method.id} onPress={() => setDraft({ ...draft, paymentSource: method.id })} style={[s.choice, draft.paymentSource === method.id && s.choiceOn]}><Text style={[s.choiceText, draft.paymentSource === method.id && s.choiceTextOn]}>{method.label}</Text></TouchableOpacity>)}
            </ScrollView>
            <View style={s.draftActions}>
              <TouchableOpacity onPress={() => setDraft(null)} style={s.cancelButton}><Text style={s.cancelText}>إلغاء</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => void confirmDraft()} disabled={saving} style={s.confirmButton}>{saving ? <ActivityIndicator color="#fff" size="small" /> : <><Ionicons name="checkmark" size={17} color="#fff" /><Text style={s.confirmText}>تأكيد التسجيل</Text></>}</TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ScrollView>
      {error ? <Text style={s.error}>{error}</Text> : null}
      <View style={s.composer}>
        <TextInput value={input} onChangeText={setInput} placeholder="اكتب سؤالك أو المصروف…" placeholderTextColor="#9AA29C" style={s.input} multiline maxLength={1200} textAlign="right" editable={!loading} onSubmitEditing={() => void send()} />
        <TouchableOpacity onPress={() => void send()} disabled={loading || !input.trim()} style={[s.sendButton, (loading || !input.trim()) && s.sendDisabled]} accessibilityLabel="إرسال">
          <Ionicons name="arrow-up" size={20} color="#fff" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  header: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  headerIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: C.mint, alignItems: "center", justifyContent: "center" },
  title: { color: C.ink, fontSize: 17, fontWeight: "800", textAlign: "right" },
  subtitle: { color: C.muted, fontSize: 10, textAlign: "right", marginTop: 2 },
  clearButton: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#EFEEE8" },
  privacyNote: { flexDirection: "row-reverse", alignItems: "center", gap: 7, marginHorizontal: 14, padding: 10, backgroundColor: C.mint, borderRadius: 12 },
  privacyText: { flex: 1, color: C.green, fontSize: 10, lineHeight: 15, textAlign: "right" },
  chatContent: { padding: 14, gap: 12, flexGrow: 1, paddingBottom: 18 },
  welcome: { alignItems: "center", paddingHorizontal: 12, paddingTop: 42 },
  welcomeIcon: { width: 62, height: 62, borderRadius: 22, backgroundColor: C.mint, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  welcomeTitle: { color: C.ink, fontSize: 18, fontWeight: "800" },
  welcomeText: { color: C.muted, fontSize: 12, textAlign: "center", lineHeight: 19, marginTop: 7, maxWidth: 310 },
  suggestions: { width: "100%", gap: 8, marginTop: 22 },
  suggestion: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 12 },
  suggestionText: { color: C.green, textAlign: "right", fontWeight: "700", fontSize: 12 },
  messageRow: { flexDirection: "row", alignItems: "flex-end", gap: 6, maxWidth: "94%" },
  userRow: { alignSelf: "flex-start", flexDirection: "row-reverse" },
  assistantRow: { alignSelf: "flex-end" },
  messageMark: { marginBottom: 8 },
  bubble: { borderRadius: 16, paddingHorizontal: 13, paddingVertical: 10, maxWidth: "100%" },
  userBubble: { backgroundColor: C.green, borderBottomLeftRadius: 5 },
  assistantBubble: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderBottomRightRadius: 5 },
  messageText: { color: C.ink, fontSize: 13, lineHeight: 20, textAlign: "right" },
  userMessageText: { color: C.white },
  loadingText: { color: C.muted, fontSize: 11 },
  draftCard: { backgroundColor: C.white, borderRadius: 18, borderWidth: 1, borderColor: "#CBDCD7", padding: 13, gap: 6 },
  draftHead: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginBottom: 5 },
  draftIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: C.mint, alignItems: "center", justifyContent: "center" },
  draftTitle: { color: C.ink, textAlign: "right", fontWeight: "800", fontSize: 13 },
  draftHint: { color: C.muted, textAlign: "right", fontSize: 10, marginTop: 2 },
  fieldLabel: { color: C.muted, textAlign: "right", fontSize: 10, fontWeight: "700", marginTop: 4 },
  fieldInput: { minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 11, paddingHorizontal: 10, color: C.ink, fontSize: 13 },
  optionRow: { flexDirection: "row-reverse", gap: 6, paddingVertical: 4 },
  choice: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 12, backgroundColor: "#F4F4F0", borderWidth: 1, borderColor: C.line },
  choiceOn: { backgroundColor: C.mint, borderColor: C.green },
  choiceText: { color: C.ink, fontSize: 10 },
  choiceTextOn: { color: C.green, fontWeight: "800" },
  draftActions: { flexDirection: "row-reverse", gap: 8, marginTop: 8 },
  cancelButton: { minHeight: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, borderRadius: 12, backgroundColor: "#F0EEE9" },
  cancelText: { color: C.muted, fontWeight: "700", fontSize: 12 },
  confirmButton: { flex: 1, minHeight: 42, borderRadius: 12, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: C.green },
  confirmText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  error: { color: C.coral, textAlign: "right", fontSize: 11, paddingHorizontal: 14, paddingBottom: 5 },
  composer: { flexDirection: "row-reverse", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 8, backgroundColor: C.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  input: { flex: 1, maxHeight: 110, minHeight: 44, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 13, paddingTop: 11, paddingBottom: 9, color: C.ink, fontSize: 13, backgroundColor: C.paper },
  sendButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: C.green, alignItems: "center", justifyContent: "center" },
  sendDisabled: { opacity: 0.45 },
});
