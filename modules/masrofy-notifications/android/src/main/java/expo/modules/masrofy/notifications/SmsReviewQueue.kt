package expo.modules.masrofy.notifications

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale

internal data class LearnedSmsMatch(
  val direction: TransactionDirection,
  val amountPiasters: Int
)

/** Holds only selected-sender messages that need human review, on this device. */
internal object SmsReviewQueue {
  private const val PREFS_NAME = "masrofy_notification_listener"
  private const val KEY_PENDING = "pending_unclassified_sms"
  private const val KEY_SEEN = "seen_unclassified_sms_ids"
  private const val KEY_RULES = "learned_sms_templates"
  private const val KEY_OVERFLOW_COUNT = "pending_unclassified_sms_overflow_count"
  private const val MAX_PENDING = 50
  private const val MAX_SEEN = 500
  private const val MAX_BODY_LENGTH = 2_000
  private const val MAX_RULES = 200
  private const val MAX_AGE_MS = 30L * 24 * 60 * 60 * 1000
  private val lock = Any()

  private fun preferences(context: Context) =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun enqueueUnknown(
    context: Context,
    sender: String,
    source: String,
    timestamp: Long,
    message: String,
    amountSuggestions: List<Int>
  ) {
    val normalizedSender = sender.trim().lowercase(Locale.ROOT)
    val body = message.take(MAX_BODY_LENGTH).trim()
    if (normalizedSender.isBlank() || source.isBlank() || timestamp <= 0L || body.isBlank()) return
    val id = hash("unknown|$normalizedSender|$source|$timestamp|$body")
    synchronized(lock) {
      val prefs = preferences(context)
      val pending = pruneExpired(readArray(prefs.getString(KEY_PENDING, null)), System.currentTimeMillis())
      val seen = readArray(prefs.getString(KEY_SEEN, null))
      val exists = (0 until seen.length()).any { seen.optString(it) == id } ||
        (0 until pending.length()).any { pending.optJSONObject(it)?.optString("id") == id }
      if (exists) {
        prefs.edit().putString(KEY_PENDING, pending.toString()).apply()
        return
      }
      if (pending.length() >= MAX_PENDING) {
        val currentOverflow = prefs.getInt(KEY_OVERFLOW_COUNT, 0)
        val nextOverflow = if (currentOverflow == Int.MAX_VALUE) currentOverflow else currentOverflow + 1
        prefs.edit()
          .putString(KEY_PENDING, pending.toString())
          .putInt(KEY_OVERFLOW_COUNT, nextOverflow)
          .apply()
        return
      }

      val suggestions = JSONArray()
      amountSuggestions.distinct().filter { it > 0 }.take(8).forEach { suggestions.put(it) }
      pending.put(
        JSONObject()
          .put("id", id)
          .put("sender", normalizedSender)
          .put("source", source)
          .put("timestamp", timestamp)
          .put("message", body)
          .put("amountSuggestions", suggestions)
      )
      prefs.edit().putString(KEY_PENDING, pending.toString()).apply()
    }
  }

  fun readPending(context: Context): List<Map<String, Any>> = synchronized(lock) {
    val prefs = preferences(context)
    val original = readArray(prefs.getString(KEY_PENDING, null))
    val pending = pruneExpired(original, System.currentTimeMillis())
    if (pending.length() != original.length()) prefs.edit().putString(KEY_PENDING, pending.toString()).apply()
    buildList {
      for (index in 0 until pending.length()) {
        val item = pending.optJSONObject(index) ?: continue
        val id = item.optString("id")
        val sender = item.optString("sender")
        val source = item.optString("source")
        val timestamp = item.optLong("timestamp", 0L)
        val message = item.optString("message").take(MAX_BODY_LENGTH)
        if (id.length != 64 || sender.isBlank() || source.isBlank() || timestamp <= 0L || message.isBlank()) continue
        val suggestions = buildList {
          val values = item.optJSONArray("amountSuggestions") ?: JSONArray()
          for (i in 0 until values.length()) values.optInt(i).takeIf { it > 0 }?.let(::add)
        }
        add(
          mapOf(
            "id" to id,
            "sender" to sender,
            "source" to source,
            "timestamp" to timestamp,
            "message" to message,
            "amountSuggestions" to suggestions
          )
        )
      }
    }
  }

  fun overflowCount(context: Context): Int = synchronized(lock) {
    preferences(context).getInt(KEY_OVERFLOW_COUNT, 0)
  }

  fun clearOverflowCount(context: Context) = synchronized(lock) {
    preferences(context).edit().putInt(KEY_OVERFLOW_COUNT, 0).apply()
  }

  fun resolve(
    context: Context,
    id: String,
    directionValue: String,
    amountPiasters: Int,
    rememberTemplate: Boolean
  ): Boolean {
    if (id.length != 64 || amountPiasters <= 0) return false
    val direction = when (directionValue) {
      TransactionDirection.OUTGOING.wireValue -> TransactionDirection.OUTGOING
      TransactionDirection.INCOMING.wireValue -> TransactionDirection.INCOMING
      else -> return false
    }

    val item = synchronized(lock) {
      val prefs = preferences(context)
      val pending = pruneExpired(readArray(prefs.getString(KEY_PENDING, null)), System.currentTimeMillis())
      val index = (0 until pending.length()).firstOrNull { pending.optJSONObject(it)?.optString("id") == id }
        ?: return@synchronized null
      pending.optJSONObject(index)?.let { JSONObject(it.toString()) }
    } ?: return false

    val sender = item.optString("sender")
    val source = item.optString("source")
    val timestamp = item.optLong("timestamp", 0L)
    val message = item.optString("message").take(MAX_BODY_LENGTH)
    if (sender.isBlank() || source.isBlank() || timestamp <= 0L || message.isBlank()) return false

    if (rememberTemplate) {
      val suggestions = readSuggestions(item)
      val amountIndex = suggestions.indexOf(amountPiasters)
      if (amountIndex >= 0) saveRule(context, sender, source, message, direction, amountIndex)
    }

    // The selected amount/direction still enters the ordinary pending-review queue.
    // The existing confirmation step remains responsible for changing the ledger.
    NotificationQueue.enqueue(
      context = context,
      source = source,
      amountPiasters = amountPiasters,
      description = null,
      timestamp = timestamp,
      channel = "sms",
      eventIdSeed = "$sender|$timestamp|$message",
      direction = direction
    )
    remove(context, id)
    return true
  }

  fun dismiss(context: Context, id: String): Boolean = remove(context, id)

  fun matchLearnedTemplate(
    context: Context,
    sender: String,
    source: String,
    message: String
  ): LearnedSmsMatch? {
    if (NotificationParser.isFailureOrReversal(message)) return null
    val normalizedSender = sender.trim().lowercase(Locale.ROOT)
    val signature = SmsTemplateMatcher.signature(normalizedSender, source, message)
    val rules = readArray(preferences(context).getString(KEY_RULES, null))
    val match = (0 until rules.length()).asSequence()
      .mapNotNull { rules.optJSONObject(it) }
      .firstOrNull {
        it.optString("sender") == normalizedSender &&
          it.optString("source") == source &&
          it.optString("signature") == signature
      } ?: return null
    val direction = when (match.optString("direction")) {
      TransactionDirection.OUTGOING.wireValue -> TransactionDirection.OUTGOING
      TransactionDirection.INCOMING.wireValue -> TransactionDirection.INCOMING
      else -> return null
    }
    val amountIndex = match.optInt("amountIndex", -1)
    val amount = NotificationParser.reviewAmountSuggestions(message).getOrNull(amountIndex) ?: return null
    return LearnedSmsMatch(direction, amount)
  }

  /** Drop temporary message bodies and learned rules when a sender is disabled or remapped. */
  fun retainEnabledSenders(context: Context, enabled: Map<String, String>) {
    val normalizedEnabled = enabled.mapKeys { it.key.trim().lowercase(Locale.ROOT) }
    synchronized(lock) {
      val prefs = preferences(context)
      val pending = readArray(prefs.getString(KEY_PENDING, null))
      val retainedPending = JSONArray()
      for (index in 0 until pending.length()) {
        val item = pending.optJSONObject(index) ?: continue
        val sender = item.optString("sender")
        if (normalizedEnabled[sender] == item.optString("source")) retainedPending.put(item)
      }
      val rules = readArray(prefs.getString(KEY_RULES, null))
      val retainedRules = JSONArray()
      for (index in 0 until rules.length()) {
        val item = rules.optJSONObject(index) ?: continue
        val sender = item.optString("sender")
        if (normalizedEnabled[sender] == item.optString("source")) retainedRules.put(item)
      }
      prefs.edit()
        .putString(KEY_PENDING, retainedPending.toString())
        .putString(KEY_RULES, retainedRules.toString())
        .apply()
    }
  }

  private fun saveRule(
    context: Context,
    sender: String,
    source: String,
    message: String,
    direction: TransactionDirection,
    amountIndex: Int
  ) {
    val normalizedSender = sender.trim().lowercase(Locale.ROOT)
    val signature = SmsTemplateMatcher.signature(normalizedSender, source, message)
    synchronized(lock) {
      val prefs = preferences(context)
      val rules = readArray(prefs.getString(KEY_RULES, null))
      val retained = JSONArray()
      for (index in 0 until rules.length()) {
        val item = rules.optJSONObject(index) ?: continue
        val sameRule = item.optString("sender") == normalizedSender &&
          item.optString("source") == source && item.optString("signature") == signature
        if (!sameRule) retained.put(item)
      }
      retained.put(
        JSONObject()
          .put("sender", normalizedSender)
          .put("source", source)
          .put("signature", signature)
          .put("direction", direction.wireValue)
          .put("amountIndex", amountIndex)
      )
      while (retained.length() > MAX_RULES) retained.remove(0)
      prefs.edit().putString(KEY_RULES, retained.toString()).apply()
    }
  }

  private fun remove(context: Context, id: String): Boolean = synchronized(lock) {
    val prefs = preferences(context)
    val pending = readArray(prefs.getString(KEY_PENDING, null))
    val retained = JSONArray()
    var removed = false
    for (index in 0 until pending.length()) {
      val item = pending.optJSONObject(index) ?: continue
      if (item.optString("id") == id) removed = true else retained.put(item)
    }
    if (removed) {
      val seen = readArray(prefs.getString(KEY_SEEN, null))
      if ((0 until seen.length()).none { seen.optString(it) == id }) seen.put(id)
      while (seen.length() > MAX_SEEN) seen.remove(0)
      prefs.edit()
        .putString(KEY_PENDING, retained.toString())
        .putString(KEY_SEEN, seen.toString())
        .apply()
    }
    removed
  }

  private fun readSuggestions(item: JSONObject): List<Int> {
    val values = item.optJSONArray("amountSuggestions") ?: JSONArray()
    return buildList { for (index in 0 until values.length()) values.optInt(index).takeIf { it > 0 }?.let(::add) }
  }

  private fun pruneExpired(items: JSONArray, now: Long): JSONArray {
    val cutoff = now - MAX_AGE_MS
    val retained = JSONArray()
    for (index in 0 until items.length()) {
      val item = items.optJSONObject(index) ?: continue
      if (item.optLong("timestamp", 0L) >= cutoff) retained.put(item)
    }
    return retained
  }

  private fun readArray(encoded: String?): JSONArray = try {
    if (encoded.isNullOrBlank()) JSONArray() else JSONArray(encoded)
  } catch (_: Exception) {
    JSONArray()
  }

  private fun hash(value: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
    return digest.joinToString("") { byte -> "%02x".format(byte) }
  }
}
