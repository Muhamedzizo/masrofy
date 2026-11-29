package expo.modules.masrofy.notifications

import java.util.Locale

/** Canonicalizes sender IDs without fuzzy matching unrelated SMS senders. */
internal object SmsSenderMatcher {
  fun key(value: String): String {
    val trimmed = value.trim().lowercase(Locale.ROOT)
    if (trimmed.isBlank()) return ""
    val asciiDigits = trimmed.map { char ->
      when (char) {
        in '٠'..'٩' -> ('0'.code + (char.code - '٠'.code)).toChar()
        in '۰'..'۹' -> ('0'.code + (char.code - '۰'.code)).toChar()
        else -> char
      }
    }.joinToString("")
    val digitsOnly = asciiDigits.filter(Char::isDigit)
    val phoneLike = asciiDigits.all { it.isDigit() || it == '+' || it.isWhitespace() || it in "-()./" }
    if (phoneLike && digitsOnly.isNotEmpty()) {
      var number = digitsOnly
      if (number.startsWith("00")) number = number.drop(2)
      if (number.length == 12 && number.startsWith("20")) number = "0${number.drop(2)}"
      if (number.length == 10 && number.firstOrNull() in '1'..'9') number = "0$number"
      return number
    }
    // For alphanumeric sender IDs, ignore presentation separators but require the whole ID to match.
    return asciiDigits.filter(Char::isLetterOrDigit)
  }

  fun matches(configured: String, incoming: String): Boolean {
    val expected = key(configured)
    return expected.isNotEmpty() && expected == key(incoming)
  }
}
