import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { getStatsBaseUrl } from "@/lib/stats";
import { getInstallId } from "@/lib/use-usage-ping";

const C = { paper: "#F7F5EF", green: "#0F766E", ink: "#182423", muted: "#77817C", line: "#E8E5DC", white: "#FFFFFF" };

export default function FeedbackScreen() {
  const router = useRouter();
  const base = getStatsBaseUrl();
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  const send = async () => {
    setError("");
    const text = message.trim();
    if (text.length < 3) { setError("اكتب رسالتك الأول."); return; }
    if (!base) { setError("الإرسال غير متاح في النسخة دي."); return; }
    setSending(true);
    try {
      // Only what is typed on this screen, plus the anonymous install id and app version.
      const res = await fetch(`${base}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: await getInstallId(),
          version: Constants.expoConfig?.version ?? "",
          message: text.slice(0, 1000),
          contact: contact.trim().slice(0, 100),
        }),
      });
      if (!res.ok) throw new Error("bad");
      setDone(true);
      setMessage("");
    } catch {
      setError("ما قدرناش نبعت. تأكد من النت وجرّب تاني.");
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <TouchableOpacity onPress={() => router.back()} style={s.back}>
          <Ionicons name="arrow-forward" size={20} color={C.ink} />
        </TouchableOpacity>
        <Text style={s.title}>ابعت رأيك</Text>
        <Text style={s.note}>
          بيتبعت النص اللي بتكتبه هنا بس، مع رقم النسخة. مفيش أي مصروفات أو رسائل بتتبعت. الاسم أو وسيلة التواصل اختيارية.
        </Text>
        {done ? (
          <View style={s.ok}><Text style={s.okText}>وصلت رسالتك، شكرًا.</Text></View>
        ) : (
          <>
            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder="مشكلة، فكرة، أي ملاحظة..."
              placeholderTextColor="#969F99"
              multiline
              maxLength={1000}
              style={[s.input, { height: 140, textAlignVertical: "top" }]}
            />
            <TextInput
              value={contact}
              onChangeText={setContact}
              placeholder="واتساب أو إيميل لو عايز نرد عليك (اختياري)"
              placeholderTextColor="#969F99"
              maxLength={100}
              style={s.input}
            />
            {error ? <Text style={s.error}>{error}</Text> : null}
            <TouchableOpacity onPress={send} disabled={sending} style={[s.btn, sending && { opacity: 0.6 }]}>
              <Text style={s.btnText}>{sending ? "جارٍ الإرسال..." : "إرسال"}</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  content: { padding: 20, paddingTop: 40 },
  back: { alignSelf: "flex-end", padding: 8 },
  title: { fontSize: 23, color: C.ink, fontWeight: "800", textAlign: "right", marginTop: 6 },
  note: { fontSize: 12, color: C.muted, textAlign: "right", lineHeight: 19, marginVertical: 12 },
  input: {
    backgroundColor: C.white, borderRadius: 14, borderWidth: 1, borderColor: C.line,
    padding: 12, fontSize: 14, color: C.ink, textAlign: "right", marginBottom: 12,
  },
  error: { color: "#9B3D2E", fontSize: 12, textAlign: "right", marginBottom: 8 },
  btn: { backgroundColor: C.green, borderRadius: 14, paddingVertical: 13, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "800", fontSize: 15 },
  ok: { backgroundColor: "#E8F1EC", borderRadius: 14, padding: 16 },
  okText: { color: C.green, fontWeight: "800", textAlign: "right" },
});
