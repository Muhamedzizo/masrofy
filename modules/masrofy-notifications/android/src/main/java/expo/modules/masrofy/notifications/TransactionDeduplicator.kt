package expo.modules.masrofy.notifications

/** Local-only heuristic; matching metadata only flags items for human review. */
internal object CrossChannelCandidateDetector {
  private const val CROSS_CHANNEL_WINDOW_MS = 2 * 60 * 1000L

  fun isPotentialDuplicate(
    firstSource: String,
    firstAmountPiasters: Int,
    firstDirection: TransactionDirection,
    firstTimestamp: Long,
    firstChannel: String,
    secondSource: String,
    secondAmountPiasters: Int,
    secondDirection: TransactionDirection,
    secondTimestamp: Long,
    secondChannel: String
  ): Boolean {
    if (firstSource != secondSource || firstAmountPiasters != secondAmountPiasters) return false
    if (firstDirection != secondDirection || firstChannel == secondChannel) return false
    if (firstChannel !in setOf("sms", "notification") || secondChannel !in setOf("sms", "notification")) return false
    if (firstTimestamp <= 0L || secondTimestamp <= 0L) return false

    val earliest = minOf(firstTimestamp, secondTimestamp)
    val latest = maxOf(firstTimestamp, secondTimestamp)
    return latest - earliest <= CROSS_CHANNEL_WINDOW_MS
  }
}
