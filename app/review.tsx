import { useCallback, useState } from "react";
import {
  Alert,
  Platform as RNPlatform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { getCategory } from "@/lib/categories";
import {
  deleteExpense,
  Expense,
  ingestCandidates,
  listExpenses,
  saveExpense,
} from "@/lib/expense-db";
import { formatDate, formatPiasters, parseAmountToPiasters } from "@/lib/money";
import { loadPaymentMethods } from "@/lib/personalization";
import {
  acknowledgeCandidates,
  drainPendingCandidates,
  drainPendingSmsReviews,
  dismissPendingSmsReview,
  clearPendingSmsReviewOverflowCount,
  getPendingSmsReviewOverflowCount,
  resolvePendingSmsReview,
} from "@/lib/notification-bridge";
import type { PendingSmsReview, TransactionDirection } from "@/lib/notification-bridge";
const C = {
  paper: "#F7F5EF",
  green: "#0F766E",
  ink: "#182423",
  muted: "#77817C",
  amber: "#D5A13D",
  white: "#FFFFFF",
  line: "#E8E5DC",
  coral: "#C65F47",
};
const src: Record<string, string> = {
  instapay: "إنستا باي",
  vodafone: "فودافون كاش",
  fawry: "myFawry",
  manual: "يدوي",
};
export default function ReviewScreen() {
  const router = useRouter();
  const [items, setItems] = useState<Expense[]>([]);
  const [smsReviews, setSmsReviews] = useState<PendingSmsReview[]>([]);
  const [smsOverflowCount, setSmsOverflowCount] = useState(0);
  const [smsDecisions, setSmsDecisions] = useState<Record<string, {
    direction: TransactionDirection | null;
    amount: string;
    remember: boolean;
  }>>({});
  const [sourceLabels, setSourceLabels] = useState<Record<string, string>>(src);
  const [syncNote, setSyncNote] = useState("");
  const load = useCallback(async () => {
    if (RNPlatform.OS === "android") {
      try {
        const candidates = await drainPendingCandidates();
        if (candidates.length) {
          await ingestCandidates(candidates);
          await acknowledgeCandidates(candidates.map((c) => c.id));
        }
        setSyncNote("");
      } catch {
        setSyncNote(
          "تعذّر الاتصال بخدمة الالتقاط حاليًا. تقدر تضيف مصروف يدويًا.",
        );
      }
    }
    const [pendingItems, unknownSms, methods, overflowCount] = await Promise.all([
      listExpenses("pending"),
      RNPlatform.OS === "android" ? drainPendingSmsReviews() : Promise.resolve([] as PendingSmsReview[]),
      loadPaymentMethods(),
      RNPlatform.OS === "android" ? getPendingSmsReviewOverflowCount() : Promise.resolve(0),
    ]);
    setItems(pendingItems);
    setSmsReviews(unknownSms);
    setSmsOverflowCount(overflowCount);
    setSourceLabels({
      ...src,
      ...Object.fromEntries(methods.map((method) => [method.id, method.label])),
    });
    setSmsDecisions((current) => {
      const next = { ...current };
      for (const message of unknownSms) {
        if (!next[message.id]) {
          next[message.id] = {
            direction: null,
            amount: message.amountSuggestions.length === 1
              ? (message.amountSuggestions[0] / 100).toFixed(2)
              : "",
            remember: false,
          };
        }
      }
      return next;
    });
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const actionConfirm = (item: Expense) => {
    void saveExpense({ ...item, status: "confirmed" }).then(load);
  };
  const actionDelete = (item: Expense) => {
    const run = () => void deleteExpense(item.id).then(load);
    if (RNPlatform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm("حذف الاقتراح نهائيًا؟")
      )
        run();
      return;
    }
    Alert.alert("حذف الاقتراح؟", "لن يُضاف هذا المصروف إلى السجل.", [
      { text: "رجوع", style: "cancel" },
      { text: "حذف", style: "destructive", onPress: run },
    ]);
  };
  const updateSmsDecision = (
    id: string,
    update: Partial<{ direction: TransactionDirection | null; amount: string; remember: boolean }>,
  ) => setSmsDecisions((current) => {
    const existing = current[id] ?? { direction: null, amount: "", remember: false };
    return { ...current, [id]: { ...existing, ...update } };
  });
  const actionClassifySms = async (message: PendingSmsReview) => {
    const decision = smsDecisions[message.id];
    const amountPiasters = parseAmountToPiasters(decision?.amount ?? "");
    if (!decision?.direction) {
      Alert.alert("اختاري اتجاه الحركة", "هل المبلغ خرج منك أم دخل إليك؟");
      return;
    }
    if (!amountPiasters) {
      Alert.alert("اختاري مبلغ العملية", "اكتبي مبلغًا صحيحًا أو اختاري مبلغًا مقترحًا من نص الرسالة.");
      return;
    }
    const canLearn = message.amountSuggestions.includes(amountPiasters);
    if (decision.remember && !canLearn) {
      Alert.alert(
        "لا يمكن تعلّم المبلغ بأمان",
        "المبلغ الذي أدخلته يدويًا ليس من المبالغ التي استخرجها التطبيق؛ سنصنّف هذه الرسالة فقط، وستحتاج الرسائل التالية إلى مراجعة أيضًا.",
      );
      return;
    }
    const resolved = await resolvePendingSmsReview(
      message.id,
      decision.direction,
      amountPiasters,
      decision.remember && canLearn,
    );
    if (!resolved) {
      Alert.alert("تعذر تصنيف الرسالة", "حاول تحديث صندوق المراجعة ثم أعد المحاولة.");
      return;
    }
    await load();
  };
  const actionDismissSms = (message: PendingSmsReview) => {
    Alert.alert(
      "تجاهل الرسالة؟",
      "سيُحذف نصها المؤقت من الجهاز، ولن تُضاف إلى سجلك.",
      [
        { text: "رجوع", style: "cancel" },
        {
          text: "تجاهل وحذف",
          style: "destructive",
          onPress: () => void dismissPendingSmsReview(message.id).then(load),
        },
      ],
    );
  };
  const acknowledgeSmsOverflow = async () => {
    await clearPendingSmsReviewOverflowCount();
    setSmsOverflowCount(0);
  };
  return (
    <View style={s.screen}>
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.back}>
            <Ionicons name="arrow-forward" size={20} color={C.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>خطوة قبل السجل</Text>
            <Text style={s.title}>صندوق المراجعة</Text>
          </View>
          <View style={s.count}>
            <Text style={s.countNum}>{items.length + smsReviews.length}</Text>
          </View>
        </View>
        <View style={s.note}>
          <View style={s.noteIcon}>
            <Ionicons name="eye-outline" size={20} color="#8B6720" />
          </View>
          <View style={{ flex: 1, alignItems: "flex-end" }}>
            <Text style={s.noteTitle}>قرارك هو الأساس</Text>
              <Text style={s.noteText}>
                العمليات المقترحة مش محسوبة ضمن مصروفاتك أو رصيدك. راجع اتجاه كل
                عملية ومبلغها، ثم أكّدها أو عدّلها أو احذفها.
            </Text>
          </View>
        </View>
        {syncNote ? (
          <View style={s.warning}>
            <Ionicons
              name="information-circle-outline"
              size={18}
              color="#8B6720"
            />
            <Text style={s.warningText}>{syncNote}</Text>
          </View>
        ) : null}
        {smsOverflowCount > 0 ? (
          <View style={s.warning}>
            <Ionicons name="alert-circle-outline" size={18} color="#8B6720" />
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={s.warningText}>
                لم يُحفظ {smsOverflowCount} من رسائل المرسلين المحددين لأن صندوق SMS وصل لحده. راجع رسائل البنك أو المحفظة وأضف أي عملية ناقصة يدويًا قبل إخفاء التنبيه.
              </Text>
              <TouchableOpacity onPress={() => void acknowledgeSmsOverflow()}>
                <Text style={s.overflowAcknowledge}>تمت مراجعة الرسائل</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {smsReviews.length > 0 ? (
          <View style={s.unknownSection}>
            <Text style={s.unknownHeading}>رسائل SMS تحتاج تصنيف ({smsReviews.length})</Text>
            <Text style={s.unknownIntro}>
              الرسائل دي من المرسلين اللي اخترتهم، لكن التطبيق لم يحدد معناها بثقة. قد تكون رسالة خدمة أو رمز تحقق؛ تجاهلها. لا تصنّف رسالة رفض أو إلغاء أو استرداد كخصم/إضافة. اختيارك ينقل العملية للمراجعة العادية ولا يغيّر الرصيد حتى تؤكدها.
            </Text>
            {smsReviews.map((message) => {
              const decision = smsDecisions[message.id] ?? { direction: null, amount: "", remember: false };
              const enteredAmount = parseAmountToPiasters(decision.amount);
              const canLearn = enteredAmount !== null && message.amountSuggestions.includes(enteredAmount);
              return (
                <View style={s.smsCard} key={message.id}>
                  <View style={s.smsMeta}>
                    <Text style={s.smsSource}>{sourceLabels[message.source] ?? message.source}</Text>
                    <Text style={s.smsSender}>المرسل: {message.sender}</Text>
                    <Text style={s.date}>{formatDate(message.timestamp, true)}</Text>
                  </View>
                  <Text style={s.smsMessage} selectable>{message.message}</Text>
                  {message.amountSuggestions.length > 0 ? (
                    <>
                      <Text style={s.fieldLabel}>مبالغ محتملة — اختار مبلغ العملية، مش الرصيد أو الرسوم:</Text>
                      <View style={s.amountChoices}>
                        {message.amountSuggestions.map((amount) => (
                          <TouchableOpacity
                            key={`${message.id}_${amount}`}
                            onPress={() => updateSmsDecision(message.id, { amount: (amount / 100).toFixed(2) })}
                            style={[
                              s.amountChoice,
                              enteredAmount === amount && s.choiceSelected,
                            ]}
                          >
                            <Text style={[s.amountChoiceText, enteredAmount === amount && s.choiceTextSelected]}>
                              {formatPiasters(amount)}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  ) : (
                    <Text style={s.unknownIntro}>
                      لم يُستخرج مبلغ واضح؛ أدخل مبلغ العملية يدويًا بعد مراجعة نص الرسالة.
                    </Text>
                  )}
                  <Text style={s.fieldLabel}>المبلغ الصحيح بالجنيه:</Text>
                  <TextInput
                    value={decision.amount}
                    onChangeText={(amount) => updateSmsDecision(message.id, {
                      amount,
                      remember: message.amountSuggestions.includes(parseAmountToPiasters(amount) ?? 0)
                        ? decision.remember
                        : false,
                    })}
                    placeholder="مثال: 125.50"
                    placeholderTextColor="#9AA29C"
                    keyboardType="decimal-pad"
                    style={s.smsAmountInput}
                    textAlign="right"
                  />
                  <Text style={s.fieldLabel}>حدد اتجاه الفلوس:</Text>
                  <View style={s.directionChoices}>
                    <TouchableOpacity
                      onPress={() => updateSmsDecision(message.id, { direction: "outgoing" })}
                      style={[s.directionChoice, decision.direction === "outgoing" && s.directionOutgoingSelected]}
                    >
                      <Text style={[s.directionText, decision.direction === "outgoing" && s.directionTextSelected]}>
                        خرجت مني · خصم/دفع
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => updateSmsDecision(message.id, { direction: "incoming" })}
                      style={[s.directionChoice, decision.direction === "incoming" && s.directionIncomingSelected]}
                    >
                      <Text style={[s.directionText, decision.direction === "incoming" && s.directionTextSelected]}>
                        دخلت لي · إضافة/استلام
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    onPress={() => canLearn && updateSmsDecision(message.id, { remember: !decision.remember })}
                    disabled={!canLearn}
                    style={[s.learnChoice, !canLearn && s.learnDisabled]}
                  >
                    <Ionicons
                      name={decision.remember && canLearn ? "checkbox" : "square-outline"}
                      size={17}
                      color={canLearn ? C.green : C.muted}
                    />
                    <Text style={s.learnText}>تعلّم هذا القالب لهذا المرسل على الجهاز</Text>
                  </TouchableOpacity>
                  <Text style={s.learnHint}>
                    {canLearn
                      ? "التعلّم اختياري: يحفظ بصمة قالب واتجاهه وموقع المبلغ على الجهاز، لا نص الرسالة. أي عملية لاحقة تظل معلّقة حتى تؤكدها."
                      : "للتعلّم التلقائي، اختار مبلغًا استخرجه التطبيق من الرسالة. لو أدخلت مبلغًا يدويًا، ستظل الرسائل التالية لهذا النوع للمراجعة أيضًا."}
                  </Text>
                  <View style={s.smsActions}>
                    <TouchableOpacity onPress={() => actionDismissSms(message)} style={s.delete}>
                      <Ionicons name="trash-outline" size={16} color={C.coral} />
                      <Text style={s.deleteText}>تجاهل وحذف</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => void actionClassifySms(message)} style={s.classifyButton}>
                      <Ionicons name="checkmark" size={17} color="#fff" />
                      <Text style={s.confirmText}>تصنيف وإضافة للمراجعة</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
        {items.length === 0 && smsReviews.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}>
              <Ionicons
                name="checkmark-done-outline"
                size={27}
                color={C.green}
              />
            </View>
            <Text style={s.emptyTitle}>كله تمام</Text>
            <Text style={s.emptyText}>مفيش عمليات محتاجة مراجعة دلوقتي.</Text>
            <Text style={s.emptySmall}>
              أي اقتراح جديد هيظهر هنا قبل ما يدخل سجلك.
            </Text>
          </View>
        ) : (
          items.map((item) => {
            const cat = getCategory(item.categoryId);
            return (
              <View style={s.card} key={item.id}>
                <View style={s.cardTop}>
                  <View style={s.tag}>
                    <View style={s.tagDot} />
                    <Text style={s.tagText}>
                      {item.direction === "incoming" ? "مبلغ وارد" : "مصروف"} · بانتظارك
                    </Text>
                  </View>
                  <Text style={s.date}>
                    {formatDate(item.occurredAt, true)}
                  </Text>
                </View>
                {item.possibleDuplicate ? (
                  <View style={s.duplicateWarning}>
                    <Ionicons name="copy-outline" size={15} color="#8B6720" />
                    <Text style={s.duplicateWarningText}>
                      قد تكون هذه العملية مكررة من SMS وإشعار؛ تحقّق من كشف الحساب قبل التأكيد.
                    </Text>
                  </View>
                ) : null}
                <View style={s.amountBlock}>
                    <Text style={[s.amount, item.direction === "incoming" && { color: C.green }]}>
                      {item.direction === "incoming" ? "+ " : "− "}{formatPiasters(item.amountPiasters)}
                  </Text>
                  <View style={s.details}>
                    <Text style={s.description}>
                      {item.description || "عملية جديدة"}
                    </Text>
                    <Text style={s.meta}>
                        {sourceLabels[item.source] ?? src[item.source] ?? item.source} · {cat.label}
                    </Text>
                  </View>
                </View>
                <View style={s.rule} />
                <View style={s.actions}>
                  <TouchableOpacity
                    onPress={() => actionDelete(item)}
                    style={s.delete}
                  >
                    <Ionicons name="trash-outline" size={16} color={C.coral} />
                    <Text style={s.deleteText}>حذف</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      router.push(
                        `/add-expense?id=${encodeURIComponent(item.id)}&review=1`,
                      )
                    }
                    style={s.edit}
                  >
                    <Ionicons name="create-outline" size={16} color={C.green} />
                    <Text style={s.editText}>تعديل</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => actionConfirm(item)}
                    style={s.confirm}
                  >
                    <Ionicons name="checkmark" size={17} color="#fff" />
                    <Text style={s.confirmText}>تأكيد الإضافة</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
        <TouchableOpacity
          onPress={() => router.push("/add-expense")}
          style={s.manual}
        >
          <Ionicons name="add-circle-outline" size={19} color={C.green} />
          <Text style={s.manualText}>إضافة مصروف يدوي</Text>
        </TouchableOpacity>
        <Text style={s.privacy}>
          النص غير المعروف محفوظ مؤقتًا على الجهاز للمراجعة فقط ولا يُرسل للخادم؛ يُحذف بعد التصنيف أو التجاهل، وتُنظّف الرسائل الأقدم من 30 يومًا عند فتح الصندوق أو وصول رسالة جديدة.
        </Text>
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 },
  header: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    marginBottom: 18,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: "#EFEEE8",
    alignItems: "center",
    justifyContent: "center",
  },
  kicker: { color: C.muted, textAlign: "right", fontSize: 11 },
  title: {
    color: C.ink,
    textAlign: "right",
    fontSize: 22,
    fontWeight: "800",
    marginTop: 2,
  },
  count: {
    width: 37,
    height: 37,
    borderRadius: 13,
    backgroundColor: "#F5E8C7",
    alignItems: "center",
    justifyContent: "center",
  },
  countNum: { color: "#795D20", fontWeight: "800", fontSize: 15 },
  note: {
    backgroundColor: "#FBF2DC",
    borderRadius: 17,
    padding: 13,
    flexDirection: "row-reverse",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 17,
  },
  noteIcon: {
    width: 35,
    height: 35,
    borderRadius: 12,
    backgroundColor: "#F3E5C0",
    alignItems: "center",
    justifyContent: "center",
  },
  noteTitle: {
    color: C.ink,
    fontSize: 12,
    fontWeight: "800",
    textAlign: "right",
  },
  noteText: {
    color: "#786641",
    fontSize: 11,
    lineHeight: 17,
    textAlign: "right",
    marginTop: 4,
  },
  warning: {
    flexDirection: "row-reverse",
    gap: 8,
    padding: 11,
    backgroundColor: "#FFF8E8",
    borderRadius: 13,
    marginBottom: 12,
  },
  warningText: {
    flex: 1,
    textAlign: "right",
    fontSize: 11,
    color: "#745820",
    lineHeight: 17,
  },
  overflowAcknowledge: { color: "#745820", fontSize: 10, fontWeight: "800", marginTop: 7, textAlign: "right" },
  duplicateWarning: { flexDirection: "row-reverse", alignItems: "center", gap: 6, padding: 8, marginTop: 10, borderRadius: 10, backgroundColor: "#FFF8E8" },
  duplicateWarningText: { flex: 1, color: "#745820", fontSize: 10, lineHeight: 15, textAlign: "right" },
  empty: {
    alignItems: "center",
    paddingVertical: 43,
    paddingHorizontal: 18,
    backgroundColor: C.white,
    borderRadius: 22,
    marginTop: 3,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: "#E7F1EC",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 13,
  },
  emptyTitle: { color: C.ink, fontSize: 18, fontWeight: "800" },
  emptyText: { color: C.ink, fontSize: 12, marginTop: 7 },
  emptySmall: {
    color: C.muted,
    fontSize: 10,
    marginTop: 4,
    textAlign: "center",
  },
  card: {
    backgroundColor: C.white,
    borderRadius: 21,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#F0E9D8",
  },
  cardTop: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    alignItems: "center",
  },
  tag: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FBF2DC",
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  tagDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: C.amber },
  tagText: { fontSize: 10, fontWeight: "700", color: "#806023" },
  date: { fontSize: 10, color: C.muted },
  amountBlock: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 18,
    marginBottom: 14,
  },
  amount: { fontSize: 23, color: C.ink, fontWeight: "800" },
  details: { alignItems: "flex-end", flexShrink: 1, marginLeft: 8 },
  description: {
    fontSize: 13,
    color: C.ink,
    fontWeight: "700",
    textAlign: "right",
  },
  meta: { fontSize: 10, color: C.muted, marginTop: 4 },
  rule: { height: 1, backgroundColor: C.line, marginBottom: 12 },
  actions: { flexDirection: "row-reverse", alignItems: "center", gap: 7 },
  delete: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  deleteText: { color: C.coral, fontSize: 10, fontWeight: "700" },
  edit: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#EAF2EE",
  },
  editText: { color: C.green, fontSize: 10, fontWeight: "700" },
  confirm: {
    flex: 1,
    flexDirection: "row-reverse",
    justifyContent: "center",
    alignItems: "center",
    gap: 5,
    paddingVertical: 11,
    borderRadius: 13,
    backgroundColor: C.green,
  },
  confirmText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  manual: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 14,
    marginTop: 6,
  },
  manualText: { color: C.green, fontSize: 12, fontWeight: "700" },
  unknownSection: { marginBottom: 15 },
  unknownHeading: { color: C.ink, textAlign: "right", fontSize: 15, fontWeight: "800", marginBottom: 6 },
  unknownIntro: { color: C.muted, textAlign: "right", fontSize: 10, lineHeight: 16, marginBottom: 9 },
  smsCard: { backgroundColor: C.white, borderRadius: 18, padding: 13, marginBottom: 10, borderWidth: 1, borderColor: "#E7D9B5" },
  smsMeta: { alignItems: "flex-end", marginBottom: 8, gap: 3 },
  smsSource: { color: C.ink, fontSize: 12, fontWeight: "800", textAlign: "right" },
  smsSender: { color: C.muted, fontSize: 9, textAlign: "right" },
  smsMessage: { color: C.ink, backgroundColor: "#F7F5EF", borderRadius: 11, padding: 10, fontSize: 11, lineHeight: 18, textAlign: "right", marginBottom: 9 },
  fieldLabel: { color: C.ink, fontSize: 10, fontWeight: "700", textAlign: "right", marginTop: 7, marginBottom: 5 },
  amountChoices: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 7 },
  amountChoice: { borderWidth: 1, borderColor: C.line, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "#fff" },
  choiceSelected: { borderColor: C.green, backgroundColor: "#E8F1EC" },
  amountChoiceText: { color: C.ink, fontSize: 10 },
  choiceTextSelected: { color: C.green, fontWeight: "800" },
  smsAmountInput: { minHeight: 42, borderRadius: 11, backgroundColor: "#F7F5EF", paddingHorizontal: 11, color: C.ink, fontSize: 12 },
  directionChoices: { flexDirection: "row-reverse", gap: 7 },
  directionChoice: { flex: 1, minHeight: 40, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  directionOutgoingSelected: { borderColor: C.coral, backgroundColor: "#FBEBE6" },
  directionIncomingSelected: { borderColor: C.green, backgroundColor: "#E8F1EC" },
  directionText: { color: C.muted, fontSize: 9, textAlign: "center" },
  directionTextSelected: { color: C.ink, fontWeight: "800" },
  learnChoice: { flexDirection: "row-reverse", alignItems: "center", gap: 7, paddingVertical: 9 },
  learnDisabled: { opacity: 0.55 },
  learnText: { color: C.ink, fontSize: 10, textAlign: "right", flexShrink: 1 },
  learnHint: { color: C.muted, fontSize: 9, lineHeight: 14, textAlign: "right" },
  smsActions: { flexDirection: "row-reverse", alignItems: "center", gap: 7, marginTop: 8 },
  classifyButton: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 11, paddingHorizontal: 6, borderRadius: 12, backgroundColor: C.green },
  privacy: { color: C.muted, fontSize: 10, textAlign: "center", marginTop: 4 },
});
