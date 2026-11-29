package expo.modules.masrofy.notifications

import java.math.BigDecimal
import java.math.RoundingMode
import java.util.Locale

internal enum class TransactionDirection(val wireValue: String) {
  OUTGOING("outgoing"),
  INCOMING("incoming")
}

internal data class ParsedNotification(
  val amountPiasters: Int,
  val description: String?,
  val direction: TransactionDirection
)

internal object NotificationParser {
  private const val MAX_PAYEE_LENGTH = 48

  private data class AmountCandidate(
    val start: Int,
    val end: Int,
    val amountPiasters: Int
  )

  private val amountPattern = Regex(
    "(?<![\\p{L}\\d])((?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|" +
      "\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?))(?!\\d)"
  )
  private val currencyPattern = Regex("(?i)(?:\\bEGP\\b|\\bL\\.?E\\.?\\b|جنيه(?:\\s+مصري)?|ج\\s*\\.?\\s*م\\s*\\.?)")

  private val failurePattern = Regex(
    "(?i)\\b(?:fail(?:ed|ure)?|declined|rejected|pending|processing|cancelled|canceled|unsuccessful|reversed|refunded)\\b|" +
      "(?:فشل|فاشل|مرفوض|رفض|معلقة|معلق|قيد المعالجة|لم تتم|ألغيت|الغيت|ملغاة|مسترد|تم الإلغاء|تم الالغاء)"
  )

  private val englishIncomingAction = Regex(
    "(?i)\\b(?:received|incoming|credited|deposited|deposit|cash\\s*-?\\s*in|money\\s+in|" +
      "transfer\\s+received|received\\s+transfer|added\\s+to\\s+(?:your\\s+)?(?:account|wallet))\\b"
  )
  private val englishOutgoingAction = Regex(
    "(?i)\\b(?:sent|paid|payment|debited|debit|purchase|withdrawn|withdrawal|withdrew|" +
      "cash\\s*-?\\s*out|outgoing|transfer\\s+sent|transferred\\s+from\\s+your\\s+(?:account|wallet))\\b"
  )
  private val arabicIncomingAction = Regex(
    "(?:استلام|استلم|استقبل|وارد|إيداع|ايداع|تم\\s+إيداع|تم\\s+ايداع|" +
      "(?:تم\\s+)?(?:إضافة|اضافة)\\s+(?:تحويل|مبلغ|رصيد)|أضيف\\s+(?:إلى|الى)|" +
      "وصل\\s+(?:إليك|اليك)|دخل\\s+(?:إلى|الى)\\s+(?:حسابك|محفظتك)|" +
      "تم\\s+تحويل\\s+(?:لحظي\\s+)?(?:وارد|إليك|اليك))"
  )
  private val arabicOutgoingAction = Regex(
    "(?:خصم|تم\\s+خصم|دفع|تم\\s+الدفع|دفعت|سداد|تم\\s+السداد|شراء|تم\\s+الشراء|" +
      "سحب|تم\\s+السحب|إرسال|ارسال|تم\\s+الإرسال|تم\\s+الارسال|تحويل\\s+صادر)"
  )
  private val transferPattern = Regex("(?i)\\btransfer(?:red)?\\b|تحويل")
  private val englishTransferToPattern = Regex("(?i)\\btransfer(?:red)?\\b[\\s\\S]{0,100}\\bto\\b")
  private val englishTransferFromPattern = Regex("(?i)\\btransfer(?:red)?\\b[\\s\\S]{0,100}\\bfrom\\b")
  private val arabicTransferToPattern = Regex("تحويل[\\s\\S]{0,120}?(?:إلى|الى|لدى)")
  private val arabicTransferFromPattern = Regex("تحويل[\\s\\S]{0,120}?\\sمن\\s")
  private val arabicCompletedTransferPattern = Regex("(?:تم\\s+)?(?:تنفيذ|إجراء|اجراء)\\s+تحويل")
  private val serviceFeePattern = Regex("(?i)(?:service\\s+fees?|transaction\\s+fees?|\\bfees?\\b|مصاريف\\s+الخدمة|رسوم(?:\\s+الخدمة|\\s+التحويل)?|عمولة)")

  private val balanceContextPattern = Regex(
    "(?i)(?:available\\s+balance|current\\s+balance|remaining\\s+balance|balance\\s*(?:is|:|=)|available\\s*(?:is|:|=)?|" +
      "الرصيد(?:\\s+(?:الحالي|المتاح|المتبقي|بعد\\s+العملية))?|المتاح|المتبقي|رصيدك|رصيد\\s+حسابك)"
  )
  private val feeContextPattern = Regex(
    "(?i)(?:service\\s+fees?|transaction\\s+fees?|\\bfees?\\b|مصاريف\\s+الخدمة|رسوم(?:\\s+الخدمة|\\s+التحويل)?|عمولة)"
  )
  private val referenceContextPattern = Regex(
    "(?i)(?:reference|ref\\.?|transaction\\s*(?:id|number|no\\.?|reference)|authorization\\s*(?:code|number)|card\\s*(?:ending|number)|phone\\s*(?:number)?|" +
      "رقم\\s*(?:المرجع|مرجعي|العملية|البطاقة|الهاتف|التليفون|خدمة\\s+العملاء)|مرجع)"
  )
  private val transactionAmountLabelPattern = Regex(
    "(?i)(?:amount(?:\\s+of)?|transaction\\s+amount|debit(?:ed)?|deducted|charged|paid|sent|credited|received|" +
      "مبلغ(?:\\s+العملية)?|بمبلغ|بقيمة|قيمة\\s+العملية|تم\\s+خصم|خصم|تم\\s+تحويل|تحويل)\\D{0,35}$"
  )

  private val labelledPayeePattern = Regex(
    "(?im)(?:\\b(?:merchant|payee|recipient|beneficiary|vendor)\\b|(?:اسم\\s+)?(?:التاجر|المستفيد|الجهة|المتلقي))\\s*[:：=\\-]\\s*([^\\n,;|]+)"
  )
  private val englishPayeePattern = Regex("(?i)\\b(?:to|at)\\s+([^\\n,;|.!?]+)")
  private val arabicPayeePattern = Regex("(?:إلى|الى|لدى)\\s*[:：]?\\s*([^\\n,;|.!?]+)")
  private val leadingPayeeLabelPattern = Regex(
    "(?i)^(?:merchant|payee|recipient|beneficiary|vendor|(?:اسم\\s+)?(?:التاجر|المستفيد|الجهة|المتلقي))\\s*[:：=\\-]?\\s*"
  )
  private val trailingStatusPattern = Regex(
    "(?i)\\s+(?:success(?:ful)?|completed|approved|processed|بنجاح|ناجح(?:ة)?|تم\\s+بنجاح|تمت\\s+العملية)\\s*$"
  )
  private val nonPayeeWordPattern = Regex(
    "(?i)\\b(?:account|wallet|balance|transaction|reference|ref|available|card|amount|payment|transfer|status|success|completed|approved)\\b"
  )
  private val arabicNonPayeeTerms = listOf(
    "حساب", "محفظة", "رصيد", "رقم", "مرجع", "العملية", "المبلغ", "جنيه", "قيد المعالجة"
  )
  private val controlCharacters = Regex("[\\p{Cntrl}\\p{Cf}]")
  private val whitespace = Regex("\\s+")
  private val payeeCharacters = Regex("[\\p{L}\\p{M}\\s&'’.-]+")

  fun parseTransaction(rawText: String): ParsedNotification? {
    if (rawText.isBlank()) return null
    val text = normalize(rawText)
    if (failurePattern.containsMatchIn(text)) return null

    val direction = classifyDirection(text) ?: return null
    val candidates = findAmountCandidates(text)
    val distinctAmounts = candidates.distinctBy { it.amountPiasters }
    val amount = when {
      distinctAmounts.size == 1 -> distinctAmounts.single()
      else -> {
        val labelled = distinctAmounts.filter { hasTransactionAmountLabel(text, it.start) }
        labelled.singleOrNull() ?: return null
      }
    }

    return ParsedNotification(
      amountPiasters = amount.amountPiasters,
      description = parsePayee(rawText),
      direction = direction
    )
  }

  /** Kept for notification-listener callers that must only enqueue outgoing transactions. */
  fun parseOutgoingSuccessfulTransaction(rawText: String): ParsedNotification? =
    parseTransaction(rawText)?.takeIf { it.direction == TransactionDirection.OUTGOING }

  fun parseOutgoingSuccessfulAmount(rawText: String): Int? =
    parseOutgoingSuccessfulTransaction(rawText)?.amountPiasters

  /** Candidate amounts for an explicitly user-reviewed SMS; never records a transaction. */
  fun reviewAmountSuggestions(rawText: String): List<Int> {
    if (rawText.isBlank()) return emptyList()
    val text = normalize(rawText)
    return findAmountCandidates(text).distinctBy { it.amountPiasters }.map { it.amountPiasters }
  }

  fun isFailureOrReversal(rawText: String): Boolean =
    rawText.isNotBlank() && failurePattern.containsMatchIn(normalize(rawText))

  private fun classifyDirection(text: String): TransactionDirection? {
    val inboundAction = englishIncomingAction.containsMatchIn(text) || arabicIncomingAction.containsMatchIn(text)
    val outboundAction = englishOutgoingAction.containsMatchIn(text) || arabicOutgoingAction.containsMatchIn(text)
    if (inboundAction && outboundAction) return null
    if (inboundAction) return TransactionDirection.INCOMING
    if (outboundAction) return TransactionDirection.OUTGOING

    if (!transferPattern.containsMatchIn(text)) return null
    val inboundTransfer = englishTransferFromPattern.containsMatchIn(text) || arabicTransferFromPattern.containsMatchIn(text)
    val outboundTransfer = englishTransferToPattern.containsMatchIn(text) || arabicTransferToPattern.containsMatchIn(text)
    if (inboundTransfer && outboundTransfer) return null
    if (inboundTransfer) return TransactionDirection.INCOMING
    if (outboundTransfer) return TransactionDirection.OUTGOING

    // Vodafone Cash transfer receipts commonly identify an outbound transfer by its charged service fee.
    val isArabicTransfer = text.contains("تحويل")
    val hasServiceFee = serviceFeePattern.containsMatchIn(text)
    if (isArabicTransfer && hasServiceFee && text.contains("تم")) return TransactionDirection.OUTGOING
    if (arabicCompletedTransferPattern.containsMatchIn(text) && outboundTransfer) return TransactionDirection.OUTGOING
    return null
  }

  private fun findAmountCandidates(text: String): List<AmountCandidate> {
    val currencies = currencyPattern.findAll(text).toList()
    return amountPattern.findAll(text).mapNotNull { amount ->
      val adjacentCurrency = currencies.any { currency ->
        when {
          currency.range.last < amount.range.first -> {
            val gap = text.substring(currency.range.last + 1, amount.range.first)
            gap.length <= 12 && gap.none(Char::isLetterOrDigit)
          }
          amount.range.last < currency.range.first -> {
            val gap = text.substring(amount.range.last + 1, currency.range.first)
            gap.length <= 12 && gap.none(Char::isLetterOrDigit)
          }
          else -> false
        }
      }
      if (!adjacentCurrency) return@mapNotNull null

      val contextStart = (amount.range.first - 72).coerceAtLeast(0)
      val contextEnd = (amount.range.last + 73).coerceAtMost(text.length)
      val before = text.substring(contextStart, amount.range.first)
      val after = text.substring(amount.range.last + 1, contextEnd)
      if (balanceContextPattern.containsMatchIn(before) ||
        feeContextPattern.containsMatchIn(before) ||
        referenceContextPattern.containsMatchIn(before) ||
        feeContextPattern.containsMatchIn(after.take(32)) ||
        referenceContextPattern.containsMatchIn(after.take(32))) {
        return@mapNotNull null
      }

      val parsed = parsePiasters(amount.groupValues[1]) ?: return@mapNotNull null
      AmountCandidate(amount.range.first, amount.range.last + 1, parsed)
    }.toList()
  }

  private fun hasTransactionAmountLabel(text: String, amountStart: Int): Boolean {
    val prefix = text.substring((amountStart - 64).coerceAtLeast(0), amountStart)
    return transactionAmountLabelPattern.containsMatchIn(prefix)
  }

  private fun parsePayee(rawText: String): String? {
    val candidates = buildList {
      labelledPayeePattern.findAll(rawText).forEach { add(it.groupValues[1]) }
      englishPayeePattern.findAll(rawText).forEach { add(it.groupValues[1]) }
      arabicPayeePattern.findAll(rawText).forEach { add(it.groupValues[1]) }
    }
    return candidates
      .mapNotNull(::sanitizePayee)
      .distinctBy { it.lowercase(Locale.ROOT) }
      .singleOrNull()
  }

  private fun sanitizePayee(rawValue: String): String? {
    var value = rawValue
      .replace(controlCharacters, " ")
      .replace(whitespace, " ")
      .trim()
    value = leadingPayeeLabelPattern.replace(value, "")
    value = trailingStatusPattern.replace(value, "")
    value = value
      .trim { character -> character.isWhitespace() || character in ".,;:|–—-\"'()[]" }
      .replace(whitespace, " ")

    if (value.isBlank() || value.length > MAX_PAYEE_LENGTH) return null
    if (value.any(Char::isDigit) || !payeeCharacters.matches(value)) return null
    if (value.count(Char::isLetter) < 2 || nonPayeeWordPattern.containsMatchIn(value)) return null
    val normalized = value.lowercase(Locale.ROOT)
    if (arabicNonPayeeTerms.any(normalized::contains)) return null
    return value
  }

  private fun parsePiasters(value: String): Int? {
    val normalized = normalizeDigits(value)
    val lastComma = normalized.lastIndexOf(',')
    val lastDot = normalized.lastIndexOf('.')
    val decimalSeparator = when {
      lastComma >= 0 && lastDot >= 0 -> if (lastComma > lastDot) ',' else '.'
      lastComma >= 0 && normalized.length - lastComma - 1 != 3 -> ','
      lastDot >= 0 && normalized.length - lastDot - 1 != 3 -> '.'
      else -> null
    }

    val canonical = if (decimalSeparator == null) {
      normalized.filter(Char::isDigit)
    } else {
      val integerPart = normalized.substringBeforeLast(decimalSeparator).filter(Char::isDigit)
      val fractionalPart = normalized.substringAfterLast(decimalSeparator).filter(Char::isDigit)
      if (fractionalPart.length !in 1..2) return null
      "$integerPart.$fractionalPart"
    }

    return try {
      BigDecimal(canonical)
        .movePointRight(2)
        .setScale(0, RoundingMode.UNNECESSARY)
        .intValueExact()
        .takeIf { it > 0 }
    } catch (_: ArithmeticException) {
      null
    } catch (_: NumberFormatException) {
      null
    }
  }

  private fun normalize(raw: String): String = normalizeDigits(raw)
    .replace('\u066B', '.')
    .replace('\u066C', ',')
    .replace('\u0640', ' ')
    .replace(Regex("[\\u064B-\\u065F\\u0670]"), "")
    .lowercase(Locale.ROOT)

  private fun normalizeDigits(value: String): String = buildString(value.length) {
    value.forEach { character ->
      val digit = when (character) {
        in '\u0660'..'\u0669' -> character.code - '\u0660'.code
        in '\u06F0'..'\u06F9' -> character.code - '\u06F0'.code
        else -> -1
      }
      append(if (digit >= 0) ('0'.code + digit).toChar() else character)
    }
  }
}
