import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { invokeLLM } from "./_core/llm";
import { protectedProcedure, router } from "./_core/trpc";

const aggregateLine = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(80),
  amountPiasters: z.number().int().min(0).max(1_000_000_000),
  count: z.number().int().min(0).max(100_000),
}).strict();
const periodSummary = z.object({
  period: z.string().regex(/^\d{4}-\d{2}(?:-\d{2})?$/),
  totalPiasters: z.number().int().min(0).max(1_000_000_000),
  count: z.number().int().min(0).max(100_000),
  categories: z.array(aggregateLine).max(40),
  paymentSources: z.array(aggregateLine).max(30),
}).strict();
const askInput = z.object({
  message: z.string().trim().min(1).max(1200),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(1200),
  }).strict()).max(8),
  localNow: z.string().datetime(),
  summary: z.object({
    today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    days: z.array(periodSummary).max(14),
    months: z.array(periodSummary).max(12),
  }).strict(),
  categories: z.array(z.object({ id: z.string().min(1).max(80), label: z.string().min(1).max(80) }).strict()).max(40),
  paymentMethods: z.array(z.object({ id: z.string().min(1).max(80), label: z.string().min(1).max(80) }).strict()).max(30),
}).strict();

const outputSchema = z.object({
  intent: z.enum(["answer", "expense", "clarification"]),
  reply: z.string().min(1).max(1200),
  expense: z.object({
    amount: z.number().positive().max(10_000_000).nullable(),
    occurredAt: z.string().max(40).nullable(),
    description: z.string().max(120).nullable(),
    categoryId: z.string().max(80).nullable(),
    paymentSource: z.string().max(80).nullable(),
  }).strict().nullable(),
}).strict();

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is { type: string; text: string } =>
      !!part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string",
    )
    .map((part) => part.text)
    .join("\n");
}

function parseAssistantJson(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first < 0 || last <= first) throw new Error("Invalid assistant response");
    return JSON.parse(cleaned.slice(first, last + 1));
  }
}

export const assistantRouter = router({
  ask: protectedProcedure.input(askInput).mutation(async ({ input }) => {
    const userQuestion = input.message;
    const requestContext = {
      question: userQuestion,
      localNow: input.localNow,
      dataWindow: input.summary,
      allowedCategories: input.categories,
      allowedPaymentMethods: input.paymentMethods,
    };
    try {
      const result = await invokeLLM({
        model: "gpt-6-luna",
        messages: [
          {
            role: "system",
            content: [
              "أنت مساعد مصروفات داخل تطبيق مصروفي. أجب بالعربية المصرية الواضحة، وكن مختصرًا ومفيدًا.",
              "بيانات التقرير التي تصلك مجاميع حُسبت على الهاتف لمصروفات مؤكدة فقط. لا تدّع معرفة أوصاف أو عمليات فردية؛ لا تخمّن أرقامًا غير موجودة في البيانات. إذا لم تغط البيانات الفترة المطلوبة فقل ذلك بوضوح.",
              "إذا طلب المستخدم تسجيل مصروف، أخرج intent=expense فقط عندما يكون واضحًا أنه يذكر مصروفًا خرج منه. لا تسجل تحويلًا بين أرصدته ولا دخلًا. استخرج القيمة بالجنيه والتاريخ والوصف والفئة وطريقة الدفع من الخيارات المسموحة فقط. إذا لم يُذكر التاريخ استخدم localNow. إذا لم تعرف الفئة أو وسيلة الدفع أعد null لهما ليختارهما المستخدم.",
              "إذا كان الطلب غامضًا أو لا يحتوي مبلغًا صالحًا، أعد intent=clarification واسأل سؤالًا واحدًا واضحًا. في كل الأحوال لا تحفظ أي شيء؛ التطبيق يعرض مسودة للمراجعة والتأكيد.",
              "أعد JSON صالحًا فقط بهذا الشكل: {\"intent\":\"answer|expense|clarification\",\"reply\":\"...\",\"expense\":null أو {\"amount\":number|null,\"occurredAt\":ISO-8601|null,\"description\":string|null,\"categoryId\":string|null,\"paymentSource\":string|null}}.",
            ].join("\n"),
          },
          ...input.history.map((message) => ({ role: message.role, content: message.content })),
          { role: "user", content: JSON.stringify(requestContext) },
        ],
      });
      const raw = messageText(result.choices[0]?.message?.content);
      const parsed = outputSchema.safeParse(parseAssistantJson(raw));
      if (!parsed.success) throw new Error("Assistant response did not match the expected format");
      const output = parsed.data;
      if (output.intent !== "expense") {
        return { intent: output.intent, reply: output.reply, expense: null } as const;
      }
      if (!output.expense) {
        return { intent: "clarification", reply: "اكتب تفاصيل المصروف والمبلغ حتى أجهز لك مسودة.", expense: null } as const;
      }

      const allowedCategories = new Set(input.categories.map((item) => item.id));
      const allowedSources = new Set(input.paymentMethods.map((item) => item.id));
      const expense = output.expense;
      if (!expense.amount) {
        return { intent: "clarification", reply: "ما المبلغ الذي تريد تسجيله؟", expense: null } as const;
      }
      const date = expense.occurredAt ? new Date(expense.occurredAt) : new Date(input.localNow);
      if (!Number.isFinite(date.getTime())) {
        return { intent: "clarification", reply: "متى حدث المصروف؟ اكتب التاريخ أو قل اليوم.", expense: null } as const;
      }
      return {
        intent: "expense",
        reply: output.reply,
        expense: {
          amountPiasters: Math.round(expense.amount * 100),
          occurredAt: date.toISOString(),
          description: expense.description?.trim().slice(0, 120) || "مصروف من المساعد",
          categoryId: expense.categoryId && allowedCategories.has(expense.categoryId) ? expense.categoryId : null,
          paymentSource: expense.paymentSource && allowedSources.has(expense.paymentSource) ? expense.paymentSource : null,
        },
      } as const;
    } catch {
      console.error("[assistant] Request failed");
      throw new TRPCError({ code: "BAD_GATEWAY", message: "تعذر على المساعد معالجة الطلب الآن. حاول مرة أخرى." });
    }
  }),
});
