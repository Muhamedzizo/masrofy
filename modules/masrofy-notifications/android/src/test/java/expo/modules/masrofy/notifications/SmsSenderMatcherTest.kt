package expo.modules.masrofy.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SmsSenderMatcherTest {
  @Test fun matchesEgyptianInternationalAndLocalPhoneFormats() {
    assertTrue(SmsSenderMatcher.matches("+20 10 1234 5678", "01012345678"))
    assertTrue(SmsSenderMatcher.matches("00201012345678", "+201012345678"))
  }

  @Test fun matchesArabicIndicPhoneDigits() {
    assertTrue(SmsSenderMatcher.matches("٠١٠١٢٣٤٥٦٧٨", "01012345678"))
  }

  @Test fun ignoresCaseAndPresentationSeparatorsForAlphanumericIds() {
    assertTrue(SmsSenderMatcher.matches("Fawry-Pay", "fawry pay"))
  }

  @Test fun doesNotFuzzyMatchDifferentSenders() {
    assertFalse(SmsSenderMatcher.matches("Fawry", "Fawry2"))
    assertFalse(SmsSenderMatcher.matches("01012345678", "01012345679"))
  }

  @Test fun returnsCanonicalKeys() {
    assertEquals("01012345678", SmsSenderMatcher.key("+20 10 1234 5678"))
  }
}
