package expo.modules.masrofy.notifications

import java.security.MessageDigest
import java.util.Locale

/** Builds a device-local fingerprint for a reviewed SMS template, not a reusable raw message. */
internal object SmsTemplateMatcher {
  private val controls = Regex("[\\p{Cntrl}\\p{Cf}]")
  private val whitespace = Regex("\\s+")
  private val referencePattern = Regex(
    "(?i)(reference|ref\\.?|transaction\\s*(?:id|number|no\\.?)|authorization\\s*(?:code|number)|" +
      "رقم\\s*(?:المرجع|مرجعي|العملية|البطاقة|الهاتف|التليفون)|مرجع)\\s*[:#=\\-]?\\s*[a-z0-9_-]{2,}"
  )
  private val englishPeerPattern = Regex(
    "(?i)\\b(to|from|at|merchant|payee|recipient|beneficiary|vendor)\\s+([^\\n,;|.!?]+)"
  )
  private val arabicPeerPattern = Regex("(إلى|الى|من|لدى|(?:اسم\\s+)?(?:التاجر|المستفيد|المتلقي))\\s*([^\\n,;|.!?]+)")
  private val emailPattern = Regex("(?i)[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}")
  private val urlPattern = Regex("(?i)https?://\\S+")
  private val alphaNumericIdPattern = Regex("(?i)(?<![\\p{L}])(?=[a-z0-9_-]*\\d)[a-z0-9_-]{5,}(?=\\s|$)")
  private val numberPattern = Regex("(?<![\\p{L}])\\d+(?:[.,:/-]\\d+)*(?!\\d)")

  fun signature(sender: String, source: String, rawText: String): String {
    var template = rawText
      .lowercase(Locale.ROOT)
      .replace('\u066B', '.')
      .replace('\u066C', ',')
      .replace('\u0640', ' ')
      .replace(Regex("[\\u064B-\\u065F\\u0670]"), "")
      .replace(Regex("[إأآ]"), "ا")
      .replace('ى', 'ي')
      .replace(Regex("[\\u0660-\\u0669]")) { (it.value[0].code - '\u0660'.code).toString() }
      .replace(Regex("[\\u06F0-\\u06F9]")) { (it.value[0].code - '\u06F0'.code).toString() }
      .replace(controls, " ")

    template = urlPattern.replace(template, " <url> ")
    template = emailPattern.replace(template, " <email> ")
    template = referencePattern.replace(template, "$1 <reference>")
    template = englishPeerPattern.replace(template, "$1 <party>")
    template = arabicPeerPattern.replace(template, "$1 <party>")
    template = alphaNumericIdPattern.replace(template, " <id> ")
    template = numberPattern.replace(template, " <number> ")
    template = whitespace.replace(template, " ").trim()

    val scopedTemplate = "${sender.trim().lowercase(Locale.ROOT)}|$source|$template"
    val digest = MessageDigest.getInstance("SHA-256").digest(scopedTemplate.toByteArray(Charsets.UTF_8))
    return digest.joinToString("") { byte -> "%02x".format(byte) }
  }
}
