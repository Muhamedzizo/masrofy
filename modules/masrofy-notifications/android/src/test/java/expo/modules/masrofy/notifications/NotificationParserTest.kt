package expo.modules.masrofy.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class NotificationParserTest {
  @Test
  fun `instant outgoing transfer selects the transaction amount`() {
    val parsed = NotificationParser.parseTransaction(
      "تم تنفيذ تحويل لحظي بمبلغ 4220.00 جم إلى مستفيد تجريبي"
    )

    assertNotNull(parsed)
    assertEquals(TransactionDirection.OUTGOING, parsed?.direction)
    assertEquals(422000, parsed?.amountPiasters)
  }

  @Test
  fun `card debit ignores available balance`() {
    val parsed = NotificationParser.parseTransaction(
      "تم خصم 2199 EGP من البطاقة، المتاح 1.37 EGP"
    )

    assertNotNull(parsed)
    assertEquals(TransactionDirection.OUTGOING, parsed?.direction)
    assertEquals(219900, parsed?.amountPiasters)
  }

  @Test
  fun `English IPN transfer sent is outgoing`() {
    val parsed = NotificationParser.parseTransaction(
      "IPN transfer sent with amount of EGP 140.00"
    )

    assertNotNull(parsed)
    assertEquals(TransactionDirection.OUTGOING, parsed?.direction)
    assertEquals(14000, parsed?.amountPiasters)
  }

  @Test
  fun `incoming transfer is marked as income and not expense`() {
    val parsed = NotificationParser.parseTransaction(
      "تم إضافة تحويل لحظي بمبلغ 1000.00 جم من مرسل تجريبي"
    )

    assertNotNull(parsed)
    assertEquals(TransactionDirection.INCOMING, parsed?.direction)
    assertEquals(100000, parsed?.amountPiasters)
  }

  @Test
  fun `Vodafone style outgoing transfer ignores service fee and current balance`() {
    val parsed = NotificationParser.parseTransaction(
      "تم تحويل 250 جنيه إلى مستفيد تجريبي، مصاريف الخدمة 5 جنيه، الرصيد الحالي 745 جنيه"
    )

    assertNotNull(parsed)
    assertEquals(TransactionDirection.OUTGOING, parsed?.direction)
    assertEquals(25000, parsed?.amountPiasters)
  }

  @Test
  fun `ambiguous transfer without direction is not automatically accepted`() {
    assertNull(NotificationParser.parseTransaction("تحويل بمبلغ 500.00 جنيه"))
  }

  @Test
  fun `failed transaction is not accepted`() {
    assertNull(
      NotificationParser.parseTransaction(
        "تم رفض تحويل لحظي بمبلغ 4220.00 جم إلى مستفيد تجريبي"
      )
    )
  }

  @Test
  fun `review amount suggestions do not require direction to be known`() {
    assertEquals(
      listOf(50000),
      NotificationParser.reviewAmountSuggestions("تحويل بمبلغ 500.00 جنيه")
    )
  }

  @Test
  fun `learned template fingerprint ignores changing amounts references and payees`() {
    val first = "Purchase approved: EGP 2199.00 to STORE ALPHA. Ref 12345 available balance 1.37 EGP"
    val next = "Purchase approved: EGP 450.00 to STORE BETA. Ref 98765 available balance 90.00 EGP"

    assertEquals(
      SmsTemplateMatcher.signature("wallet-sms", "fawry", first),
      SmsTemplateMatcher.signature("wallet-sms", "fawry", next)
    )
    assertEquals(
      false,
      SmsTemplateMatcher.signature("wallet-sms", "fawry", first) ==
        SmsTemplateMatcher.signature("wallet-sms", "instapay", first)
    )
  }

  @Test
  fun `matching cross-channel metadata is flagged as a possible duplicate`() {
    assertEquals(
      true,
      CrossChannelCandidateDetector.isPotentialDuplicate(
        firstSource = "wallet_a",
        firstAmountPiasters = 25000,
        firstDirection = TransactionDirection.OUTGOING,
        firstTimestamp = 1_000_000L,
        firstChannel = "sms",
        secondSource = "wallet_a",
        secondAmountPiasters = 25000,
        secondDirection = TransactionDirection.OUTGOING,
        secondTimestamp = 1_059_000L,
        secondChannel = "notification"
      )
    )
  }

  @Test
  fun `possible duplicate check excludes different amounts or directions`() {
    assertEquals(
      false,
      CrossChannelCandidateDetector.isPotentialDuplicate(
        "wallet_a", 25000, TransactionDirection.OUTGOING, 1_000_000L, "sms",
        "wallet_a", 26000, TransactionDirection.OUTGOING, 1_001_000L, "notification"
      )
    )
    assertEquals(
      false,
      CrossChannelCandidateDetector.isPotentialDuplicate(
        "wallet_a", 25000, TransactionDirection.OUTGOING, 1_000_000L, "sms",
        "wallet_a", 25000, TransactionDirection.INCOMING, 1_001_000L, "notification"
      )
    )
  }

  @Test
  fun `possible duplicate check requires a different channel and a short time window`() {
    assertEquals(
      false,
      CrossChannelCandidateDetector.isPotentialDuplicate(
        "wallet_a", 25000, TransactionDirection.OUTGOING, 1_000_000L, "sms",
        "wallet_a", 25000, TransactionDirection.OUTGOING, 1_001_000L, "sms"
      )
    )
    assertEquals(
      false,
      CrossChannelCandidateDetector.isPotentialDuplicate(
        "wallet_a", 25000, TransactionDirection.OUTGOING, 1_000_000L, "sms",
        "wallet_a", 25000, TransactionDirection.OUTGOING, 1_121_000L, "notification"
      )
    )
  }
}
