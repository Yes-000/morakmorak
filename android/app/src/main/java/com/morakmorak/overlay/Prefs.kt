package com.morakmorak.overlay

import android.content.Context
import android.content.SharedPreferences

enum class Edge { BOTTOM, TOP, LEFT, RIGHT }

/**
 * 대화 기록 한 줄. kind: chat(내 말)·reply(친구 답장)·file(첨부 파일)·
 * action(옛 상호작용 기록). 파일 줄은 [attachment] 메타를 함께 들고 있어
 * 기록 탭에서 인증 다운로드로 다시 열 수 있다.
 */
data class ChatEntry(
    val time: Long,
    val name: String,
    val mine: Boolean,
    val text: String,
    val kind: String,
    val attachment: AttachmentMeta? = null,
)

object Prefs {
    // SharedPreferences 인스턴스와 기록 JSON 파싱 결과 캐시.
    // 오버레이 tick이 매번 조회해도 파일·JSON을 다시 읽지 않게 한다.
    // 원본 문자열이 바뀐 경우에만 다시 파싱한다.
    @Volatile private var spCache: SharedPreferences? = null
    @Volatile private var quitSpCache: SharedPreferences? = null
    @Volatile private var quitRecordsRaw: String? = null
    @Volatile private var quitRecordsCache: QuitRecords? = null
    @Volatile private var chatRaw: String? = null
    @Volatile private var chatCache: List<ChatEntry>? = null

    private fun sp(ctx: Context): SharedPreferences =
        spCache ?: ctx.applicationContext
            .getSharedPreferences("morakmorak", Context.MODE_PRIVATE)
            .also { spCache = it }

    /** 캐릭터 표시 너비(px 단위 배율 2~4). */
    fun scale(ctx: Context): Int = sp(ctx).getInt("scale", 3)
    fun setScale(ctx: Context, v: Int) = sp(ctx).edit().putInt("scale", v).apply()

    fun guideSeen(ctx: Context): Boolean = sp(ctx).getBoolean("guideSeenV1", false)
    fun setGuideSeen(ctx: Context) = sp(ctx).edit().putBoolean("guideSeenV1", true).apply()

    fun nameplate(ctx: Context): Boolean = sp(ctx).getBoolean("nameplate", true)
    fun setNameplate(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("nameplate", v).apply()
    /** 이름표에 그룹명 표시. 기본 꺼짐(닉네임만). */
    fun showGroupName(ctx: Context): Boolean = sp(ctx).getBoolean("showGroupName", false)
    fun setShowGroupName(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("showGroupName", v).apply()

    /** 조용히 모드: 자동 말풍선·답장을 끈다. */
    fun quiet(ctx: Context): Boolean = sp(ctx).getBoolean("quiet", false)
    fun setQuiet(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("quiet", v).apply()

    /** 캐릭터가 돌아다니는 가장자리. */
    fun edge(ctx: Context): Edge =
        runCatching { Edge.valueOf(sp(ctx).getString("edge", Edge.BOTTOM.name)!!) }
            .getOrDefault(Edge.BOTTOM)
    fun setEdge(ctx: Context, v: Edge) = sp(ctx).edit().putString("edge", v.name).apply()

    /** 캐릭터 투명도 30~100(%). */
    fun opacity(ctx: Context): Int = sp(ctx).getInt("opacity", 100)
    fun setOpacity(ctx: Context, v: Int) = sp(ctx).edit().putInt("opacity", v).apply()

    /** 숨긴 캐릭터 이름 집합. 처음에는 주민을 숨겨 내 캐릭터만 띄운다. */
    fun hiddenChars(ctx: Context): Set<String> =
        if (sp(ctx).contains("hiddenChars")) {
            sp(ctx).getStringSet("hiddenChars", emptySet()) ?: emptySet()
        } else {
            NowPackage.residents.map { it.name }.toSet()
        }
    fun setHiddenChars(ctx: Context, v: Set<String>) =
        sp(ctx).edit().putStringSet("hiddenChars", v).apply()

    /** 앞뒤 순서: 앞에 있는 이름이 맨 앞(위)에 온다. */
    fun order(ctx: Context): List<String> =
        (sp(ctx).getString("order", null)?.split(",")?.filter { it.isNotBlank() })
            ?: listOf("나", "서연", "지호", "민준")
    fun setOrder(ctx: Context, v: List<String>) =
        sp(ctx).edit().putString("order", v.joinToString(",")).apply()

    /** 캐릭터를 숨길 앱 패키지 집합. */
    fun hiddenApps(ctx: Context): Set<String> =
        sp(ctx).getStringSet("hiddenApps", emptySet()) ?: emptySet()
    fun setHiddenApps(ctx: Context, v: Set<String>) =
        sp(ctx).edit().putStringSet("hiddenApps", v).apply()

    fun hideInApps(ctx: Context): Boolean = sp(ctx).getBoolean("hideInApps", false)
    fun setHideInApps(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("hideInApps", v).apply()

    /** 채팅 입력창 위치. -1이면 아직 정해진 위치 없음(내 캐릭터 근처에 뜬다). */
    fun inputX(ctx: Context): Int = sp(ctx).getInt("inputX", -1)
    fun inputY(ctx: Context): Int = sp(ctx).getInt("inputY", -1)
    fun setInputPos(ctx: Context, x: Int, y: Int) =
        sp(ctx).edit().putInt("inputX", x).putInt("inputY", y).apply()

    /** 설정 아이콘 위치. -1이면 기본 위치(우하단). */
    fun gearX(ctx: Context): Int = sp(ctx).getInt("gearX", -1)
    fun gearY(ctx: Context): Int = sp(ctx).getInt("gearY", -1)
    fun setGearPos(ctx: Context, x: Int, y: Int) =
        sp(ctx).edit().putInt("gearX", x).putInt("gearY", y).apply()

    /** 고정(pin)된 캐릭터 위치: 이름 -> (창 x, 창 y). 모든 캐릭터를 길게 눌러 내 화면에서만 고정/해제한다. 위치는 이 기기에만 저장되는 로컬 전용 값으로, 다른 기기·친구 화면과 동기화되지 않는다. */
    fun pins(ctx: Context): Map<String, Pair<Int, Int>> {
        val raw = sp(ctx).getString("pins", "") ?: ""
        return raw.split(";").mapNotNull { entry ->
            val parts = entry.split(":")
            if (parts.size != 3) null
            else {
                val x = parts[1].toIntOrNull(); val y = parts[2].toIntOrNull()
                if (x == null || y == null) null else parts[0] to (x to y)
            }
        }.toMap()
    }

    fun setPin(ctx: Context, name: String, x: Int, y: Int) {
        val next = pins(ctx).toMutableMap()
        next[name] = x to y
        savePins(ctx, next)
    }

    /** 모든 캐릭터의 고정을 한 번에 푼다(위치 버튼을 눌렀을 때). */
    fun clearAllPins(ctx: Context) = savePins(ctx, emptyMap())

    fun clearPin(ctx: Context, name: String) {
        val next = pins(ctx).toMutableMap()
        next.remove(name)
        savePins(ctx, next)
    }

    private fun savePins(ctx: Context, pins: Map<String, Pair<Int, Int>>) {
        val raw = pins.entries.joinToString(";") { "${it.key}:${it.value.first}:${it.value.second}" }
        sp(ctx).edit().putString("pins", raw).apply()
    }

    // ---------- 프로필 / 내 캐릭터 ----------

    /** 내 표시 이름. 내부 키는 항상 "나"이고 이름표·기록에만 이 이름을 쓴다. */
    fun myName(ctx: Context): String =
        sp(ctx).getString("myName", "나")?.takeIf { it.isNotBlank() } ?: "나"
    /** 닉네임은 [NicknameLogic] 검증을 통과한 값만 저장한다(1~20자). */
    fun setMyName(ctx: Context, v: String) =
        sp(ctx).edit()
            .putString("myName", NicknameLogic.normalize(v).take(NicknameLogic.MAX_LENGTH))
            .apply()

    /** 내 캐릭터 종류: PixelData.variantLabels의 키 (cushion/tteok/cloud/sprout/bun/pudding/potato/chestnut). */
    fun myVariant(ctx: Context): String =
        sp(ctx).getString("myVariant", "cushion")?.takeIf { it in PixelData.maps } ?: "cushion"
    fun setMyVariant(ctx: Context, v: String) =
        sp(ctx).edit().putString("myVariant", v).apply()

    /** 내 몸통 주색(ARGB). 0이면 종류 기본색. */
    fun myBodyColor(ctx: Context): Int = sp(ctx).getInt("myBodyColor", 0)
    fun setMyBodyColor(ctx: Context, v: Int) =
        sp(ctx).edit().putInt("myBodyColor", v).apply()

    /**
     * 적용 중인 자체 제작 캐릭터(서버 동기화 사본). 있으면 프리셋
     * 종류·색 대신 이 그림을 그린다. 로그아웃하면 지운다(계정 전용).
     */
    fun appliedCustom(ctx: Context): AppliedCustomCharacter? {
        val raw = sp(ctx).getString("appliedCustom", null) ?: return null
        return runCatching {
            Auth.parseAppliedCustom(org.json.JSONObject(raw))
        }.getOrNull()
    }

    fun setAppliedCustom(ctx: Context, applied: AppliedCustomCharacter?) {
        val edit = sp(ctx).edit()
        if (applied == null) {
            edit.remove("appliedCustom")
        } else {
            edit.putString("appliedCustom", Auth.appliedCustomToJson(applied).toString())
        }
        edit.putLong("myCharacterChangedAt", System.currentTimeMillis())
        edit.apply()
    }

    /** 내 캐릭터를 로컬에서 마지막으로 바꾼 시각. 서버 폴링이 방금 바꾼 값을 덮지 않게 한다. */
    fun myCharacterChangedAt(ctx: Context): Long =
        sp(ctx).getLong("myCharacterChangedAt", 0L)

    fun touchMyCharacterChanged(ctx: Context) =
        sp(ctx).edit()
            .putLong("myCharacterChangedAt", System.currentTimeMillis()).apply()

    /** 도트 에디터 임시 저장(새로 만들기). 저장·등록하면 지운다. */
    fun editorDraft(ctx: Context): CustomCharacterArt? {
        val raw = sp(ctx).getString("editorDraft", null) ?: return null
        return runCatching {
            Auth.parseCustomArt(org.json.JSONObject(raw))
        }.getOrNull()
    }

    fun setEditorDraft(ctx: Context, art: CustomCharacterArt?) {
        val edit = sp(ctx).edit()
        if (art == null) edit.remove("editorDraft")
        else edit.putString("editorDraft", Auth.customArtToJson(art).toString())
        edit.apply()
    }

    fun statusMsg(ctx: Context): String = sp(ctx).getString("statusMsg", "") ?: ""
    fun setStatusMsg(ctx: Context, v: String) =
        sp(ctx).edit().putString("statusMsg", v.trim().take(40)).apply()

    fun statusEmoji(ctx: Context): String = sp(ctx).getString("statusEmoji", "🌿") ?: "🌿"
    fun setStatusEmoji(ctx: Context, v: String) =
        sp(ctx).edit().putString("statusEmoji", v).apply()

    /**
     * 내 수동 상태: online(활동중) / away(자리비움) / offline(오프라인).
     * 수동 모드일 때만 유효 상태가 되고, 자동 모드에서는 판정값이 쓰인다.
     */
    fun presence(ctx: Context): String =
        sp(ctx).getString("presence", "online")
            ?.takeIf { it == "online" || it == "away" || it == "offline" } ?: "online"
    fun setPresence(ctx: Context, v: String) =
        sp(ctx).edit().putString("presence", v).apply()

    /**
     * 상태 모드: auto(자동 판정) / manual(수동 고정). 기본값은 자동이다.
     * 예전 버전에서 수동 presence만 저장된 기기도 presenceMode가 없으면
     * 자동이 기본이 된다(마이그레이션). 사용자가 상태 버튼을 눌러 수동으로
     * 바꾼 뒤에는 그 선택이 유지된다.
     */
    fun presenceMode(ctx: Context): String =
        sp(ctx).getString("presenceMode", "auto")
            ?.takeIf { it == "auto" || it == "manual" } ?: "auto"
    fun setPresenceMode(ctx: Context, v: String) =
        sp(ctx).edit().putString("presenceMode", if (v == "manual") "manual" else "auto").apply()

    /** 상태 버튼: 수동 모드로 전환하면서 그 상태를 함께 저장한다. */
    fun setManualPresence(ctx: Context, v: String) =
        sp(ctx).edit()
            .putString("presenceMode", "manual")
            .putString(
                "presence",
                if (v == "away" || v == "offline") v else "online",
            )
            .apply()

    /**
     * 자동 모드에서 자리비움으로 판정되기까지의 무상호작용 시간(분).
     * 0은 "전환 끔"(웹/데스크톱과 통일), 그 외 3/5/10/30.
     */
    fun awayMinutes(ctx: Context): Int =
        sp(ctx).getInt("awayMinutes", PresenceJudge.DEFAULT_AWAY_MINUTES)
            .takeIf { it == 0 || it == 3 || it == 5 || it == 10 || it == 30 }
            ?: PresenceJudge.DEFAULT_AWAY_MINUTES
    fun setAwayMinutes(ctx: Context, v: Int) =
        sp(ctx).edit()
            .putInt("awayMinutes", if (v == 0 || v == 3 || v == 10 || v == 30) v else 5)
            .apply()

    /**
     * 마지막 상호작용 시각(ms). 서비스가 죽었다 살아나도 자동 판정이
     * 처음부터 다시 시작되지 않게 저장한다. 0이면 기록 없음.
     */
    fun lastInteractionAt(ctx: Context): Long = sp(ctx).getLong("lastInteractionAt", 0L)
    fun setLastInteractionAt(ctx: Context, v: Long) =
        sp(ctx).edit().putLong("lastInteractionAt", v).apply()

    /** 화면이 꺼진 시각(ms). 화면이 켜져 있으면 0. */
    fun screenOffAt(ctx: Context): Long = sp(ctx).getLong("screenOffAt", 0L)
    fun setScreenOffAt(ctx: Context, v: Long) =
        sp(ctx).edit().putLong("screenOffAt", v).apply()

    // ---------- 크기 (5단계) ----------

    /**
     * 크기 단계 0~4. 예전 scale(2~4)만 저장된 기기는 그 값에서 환산하고,
     * 새로 저장할 때는 scale도 함께 써서 예전 화면과 어긋나지 않게 한다.
     */
    fun sizeLevel(ctx: Context): Int {
        val s = sp(ctx)
        if (!s.getBoolean("sizeLevelV2", false)) {
            val old = if (s.contains("sizeLevel")) s.getInt("sizeLevel", 0).coerceIn(0, 4)
                else if (s.contains("scale")) ((scale(ctx) - 2) * 2).coerceIn(0, 4)
                else -2 // 신규 기본값: 예전 '아주 작게'(pixel 4)
            val level = (old + 2).coerceIn(0, 6)
            s.edit().putInt("sizeLevel", level).putBoolean("sizeLevelV2", true).apply()
            return level
        }
        return s.getInt("sizeLevel", 2).coerceIn(0, 6)
    }
    fun setSizeLevel(ctx: Context, v: Int) {
        val level = v.coerceIn(0, 6)
        sp(ctx).edit().putInt("sizeLevel", level).putBoolean("sizeLevelV2", true)
            .putInt("scale", 2 + (level - 2).coerceAtLeast(0) / 2).apply()
    }

    /** 크기 단계 → 픽셀 1칸 px. 2/3/4/5/6/7/8, 기본은 4(예전 아주 작게). */
    fun pixelForLevel(level: Int): Int = 2 + level.coerceIn(0, 6)

    // ---------- 말풍선 ----------

    /** 말풍선 표시 시간 배율 50~200(%). */
    fun bubbleDurationPct(ctx: Context): Int =
        sp(ctx).getInt("bubbleDurationPct", 100).coerceIn(50, 200)
    fun setBubbleDurationPct(ctx: Context, v: Int) =
        sp(ctx).edit().putInt("bubbleDurationPct", v.coerceIn(50, 200)).apply()

    /** 말풍선 글자 크기 배율 80~140(%). */
    fun bubbleSizePct(ctx: Context): Int =
        sp(ctx).getInt("bubbleSizePct", 100).coerceIn(80, 140)
    fun setBubbleSizePct(ctx: Context, v: Int) =
        sp(ctx).edit().putInt("bubbleSizePct", v.coerceIn(80, 140)).apply()

    /** 말풍선 배경 투명도 40~100(%). */
    fun bubbleAlpha(ctx: Context): Int = sp(ctx).getInt("bubbleAlpha", 100).coerceIn(40, 100)
    fun setBubbleAlpha(ctx: Context, v: Int) =
        sp(ctx).edit().putInt("bubbleAlpha", v.coerceIn(40, 100)).apply()

    // ---------- 효과음 ----------

    fun soundOn(ctx: Context): Boolean = sp(ctx).getBoolean("soundOn", true)
    fun setSoundOn(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("soundOn", v).apply()

    /** 던지기·맞기 소리. 기본 켜짐, 효과음(soundOn)이 꺼지면 함께 꺼진다. */
    fun throwSound(ctx: Context): Boolean = sp(ctx).getBoolean("throwSound", true)
    fun setThrowSound(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("throwSound", v).apply()

    /** 효과음 볼륨 0~100. */
    fun soundVolume(ctx: Context): Int = sp(ctx).getInt("soundVolume", 60).coerceIn(0, 100)
    fun setSoundVolume(ctx: Context, v: Int) =
        sp(ctx).edit().putInt("soundVolume", v.coerceIn(0, 100)).apply()

    // ---------- 알림 · 접근성 ----------

    /** 앱 밖 알림: 캐릭터가 안 보일 때 채팅·파일·말랑공을 알린다(기본 켜짐). */
    fun notifyOutside(ctx: Context): Boolean =
        sp(ctx).getBoolean("notifyOutside", true)
    fun setNotifyOutside(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("notifyOutside", v).apply()

    /** 테마 모드: light(밝게, 기본)/dark(어둡게). */
    fun themeMode(ctx: Context): String =
        AccessibilityLogic.normalizeThemeMode(sp(ctx).getString("themeMode", "light"))
    fun setThemeMode(ctx: Context, v: String) =
        sp(ctx).edit()
            .putString("themeMode", AccessibilityLogic.normalizeThemeMode(v))
            .apply()

    /** 글자 크기 배율: 1 / 1.125 / 1.25. 기기 글자 크기에 곱해진다. */
    fun textScale(ctx: Context): Float =
        AccessibilityLogic.normalizeTextScale(sp(ctx).getFloat("textScale", 1f))
    fun setTextScale(ctx: Context, v: Float) =
        sp(ctx).edit()
            .putFloat("textScale", AccessibilityLogic.normalizeTextScale(v))
            .apply()

    /** 움직임 줄이기 강제 켜기(기기 애니메이션 끄기와 별개). */
    fun reduceMotion(ctx: Context): Boolean =
        sp(ctx).getBoolean("reduceMotion", false)
    fun setReduceMotion(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("reduceMotion", v).apply()

    // ---------- 활동 / 음악 공유 (상위 기본 OFF, 세부는 기본 켜짐) ----------

    /** 상위 활동 공유. 기본 켜짐이며 기존 사용자도 한 번 켜짐으로 옮긴다. */
    fun shareActivity(ctx: Context): Boolean {
        val prefs = sp(ctx)
        if (!prefs.getBoolean("shareActivityDefaultV2", false)) {
            prefs.edit().putBoolean("shareActivity", true)
                .putBoolean("shareActivityDefaultV2", true).apply()
            return true
        }
        return prefs.getBoolean("shareActivity", true)
    }
    fun setShareActivity(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("shareActivity", v)
            .putBoolean("shareActivityDefaultV2", true).apply()

    /**
     * 세부 활동 보이기 눈 토글. 기본 켜짐(눈 뜸)이라 곡명 같은
     * 세부는 상위를 켜면 함께 보이고, 감으면 숨는다. 상위를 꺼도
     * 선호는 남는다. 기본값이 숨김이던 버전의 저장값은 표시가
     * 없을 때 한 번 켜짐으로 옮기고, 이후 직접 끈 선택은 존중한다.
     */
    fun shareActivityDetail(ctx: Context): Boolean {
        val prefs = sp(ctx)
        if (!prefs.getBoolean("shareActivityDetailDefaultV2", false)) {
            prefs.edit()
                .putBoolean("shareActivityDetail", true)
                .putBoolean("shareActivityDetailDefaultV2", true)
                .apply()
            return true
        }
        return prefs.getBoolean("shareActivityDetail", true)
    }
    fun setShareActivityDetail(ctx: Context, v: Boolean) =
        sp(ctx).edit()
            .putBoolean("shareActivityDetail", v)
            .putBoolean("shareActivityDetailDefaultV2", true)
            .apply()

    fun activityText(ctx: Context): String = sp(ctx).getString("activityText", "") ?: ""
    fun setActivityText(ctx: Context, v: String) =
        sp(ctx).edit().putString("activityText", v.trim().take(40)).apply()

    fun shareMusic(ctx: Context): Boolean = sp(ctx).getBoolean("shareMusic", false)
    fun setShareMusic(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("shareMusic", v).apply()

    fun musicText(ctx: Context): String = sp(ctx).getString("musicText", "") ?: ""
    fun setMusicText(ctx: Context, v: String) =
        sp(ctx).edit().putString("musicText", v.trim().take(40)).apply()

    /** 세부(곡) 링크. 비어 있으면 이름 검색 링크로 폴백한다. */
    fun musicUrl(ctx: Context): String = sp(ctx).getString("musicUrl", "") ?: ""
    fun setMusicUrl(ctx: Context, v: String) =
        sp(ctx).edit().putString("musicUrl", v.trim().take(500)).apply()

    /**
     * 닉네임·활동 공유를 서버에 아직 못 보냈는지. 오프라인에서 바꾼 값은
     * 로컬에 먼저 적용하고, 다음 폴링/새로고침 때 다시 동기화한다.
     */
    fun profileSyncDirty(ctx: Context): Boolean =
        sp(ctx).getBoolean("profileSyncDirty", false)
    fun setProfileSyncDirty(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("profileSyncDirty", v).apply()

    fun activitySyncDirty(ctx: Context): Boolean =
        // 옛 버전에서 활동 공유를 켜 둔 기기는 서버에 한 번 보내야 한다.
        sp(ctx).getBoolean("activitySyncDirty", shareActivity(ctx))
    fun setActivitySyncDirty(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("activitySyncDirty", v).apply()

    // ---------- 대화 기록 (최근 3일, 최대 200줄 — 웹/데스크톱과 통일) ----------

    private const val CHAT_MAX = 200
    private const val CHAT_KEEP_MS = 3L * 24 * 60 * 60 * 1000

    fun chatHistory(ctx: Context): List<ChatEntry> {
        val raw = sp(ctx).getString("chatHistory", null) ?: return emptyList()
        val cutoff = System.currentTimeMillis() - CHAT_KEEP_MS
        val parsed = if (raw == chatRaw) chatCache else null
        val all = parsed ?: runCatching {
            val arr = org.json.JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                val attachmentId = o.optString("aid", "")
                ChatEntry(
                    time = o.optLong("t", 0L),
                    name = o.optString("n", ""),
                    mine = o.optBoolean("m", false),
                    text = o.optString("x", ""),
                    kind = o.optString("k", "chat"),
                    attachment = attachmentId.takeIf { it.isNotBlank() }?.let { id ->
                        AttachmentMeta(
                            id = id,
                            fileName = AttachmentLogic.sanitizeFileName(
                                o.optString("an", "첨부파일"),
                            ),
                            mimeType = AttachmentLogic.normalizeMime(
                                o.optString("am", ""),
                            ) ?: "application/octet-stream",
                            sizeBytes = o.optLong("as", 0L).coerceAtLeast(0L),
                        )
                    },
                )
            }
        }.getOrDefault(emptyList()).also {
            chatRaw = raw
            chatCache = it
        }
        return all.filter { it.time >= cutoff }
    }

    fun addChat(ctx: Context, entry: ChatEntry) {
        val next = (chatHistory(ctx) + entry).takeLast(CHAT_MAX)
        val arr = org.json.JSONArray()
        next.forEach { e ->
            val obj = org.json.JSONObject()
                .put("t", e.time).put("n", e.name).put("m", e.mine)
                .put("x", e.text).put("k", e.kind)
            e.attachment?.let { a ->
                obj.put("aid", a.id).put("an", a.fileName)
                    .put("am", a.mimeType).put("as", a.sizeBytes)
            }
            arr.put(obj)
        }
        sp(ctx).edit().putString("chatHistory", arr.toString()).apply()
    }

    fun clearChat(ctx: Context) {
        chatRaw = null
        chatCache = null
        sp(ctx).edit().remove("chatHistory").apply()
    }

    // ---------- 상호작용 outbox (로컬 전용, 전송 없음) ----------
    //
    // 주민에게 던진 공과 내 커지기 제스처를 구조화해 쌓아 둔다.
    // 실제 그룹 멤버 상호작용은 서버 이벤트로 바로 전송되므로 여기 쌓지 않는다.
    // 상한(OverlayLogic.INTERACTION_OUTBOX_MAX)을 넘으면 오래된 것부터 버린다.

    fun interactionOutbox(ctx: Context): List<InteractionEvent> {
        val raw = sp(ctx).getString("interactionOutbox", null) ?: return emptyList()
        return runCatching {
            val arr = org.json.JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                val type = InteractionType.fromWire(o.optString("type", ""))
                    ?: return@mapNotNull null
                val origin = InteractionOrigin.fromWire(o.optString("origin", ""))
                    ?: return@mapNotNull null
                val to = o.optString("to", "").takeIf { it.isNotBlank() }
                    ?: return@mapNotNull null
                InteractionEvent(type, to, o.optLong("at", 0L), origin)
            }
        }.getOrDefault(emptyList())
    }

    fun enqueueInteraction(ctx: Context, event: InteractionEvent) {
        val next = OverlayLogic.appendInteractionOutbox(interactionOutbox(ctx), event)
        val arr = org.json.JSONArray()
        next.forEach { e ->
            arr.put(
                org.json.JSONObject()
                    .put("type", e.type.wire).put("to", e.to)
                    .put("at", e.at).put("origin", e.origin.wire),
            )
        }
        sp(ctx).edit().putString("interactionOutbox", arr.toString()).apply()
    }

    // ---------- 감연 (QUIT_PLAN.md) ----------
    //
    // +1 시각은 개수보다 민감한 생활 패턴 정보라 별도 앱 전용 파일
    // (MODE_PRIVATE)에 저장하고, 매니페스트 allowBackup=false로 백업에서
    // 제외한다. 서버 전송·분석 SDK 연동은 없다.

    private fun quitSp(ctx: Context): SharedPreferences =
        quitSpCache ?: ctx.applicationContext
            .getSharedPreferences("morakmorak_quit", Context.MODE_PRIVATE)
            .also { quitSpCache = it }

    /**
     * 감연 캠페인 온/오프. 기본은 메신저 중심이라 신규 사용자는 OFF다.
     * 토글이 없던 버전에서 감연/금연 모드를 쓰던 기존 사용자만 켜짐으로
     * 마이그레이션되고, 그 결과를 처음 읽을 때 저장해 고정한다.
     * 꺼도 기록·감연/금연 구분은 지우지 않는다.
     */
    fun campaignOn(ctx: Context): Boolean {
        val s = quitSp(ctx)
        if (s.contains("campaignOn")) return s.getBoolean("campaignOn", false)
        val migrated = QuitDomain.campaignOn(null, s.getString("mode", null))
        s.edit().putBoolean("campaignOn", migrated).apply()
        return migrated
    }

    fun setCampaignOn(ctx: Context, v: Boolean) {
        val s = quitSp(ctx)
        val edit = s.edit().putBoolean("campaignOn", v)
        // 켤 때 감연/금연 구분이 없으면 감연(줄이는 연습)을 기본으로 둔다.
        // 끌 때는 구분을 그대로 남겨 다시 켜면 이전 구분으로 돌아간다.
        if (v && s.getString("mode", null) !in listOf("reduce", "quit")) {
            edit.putString("mode", "reduce")
        }
        edit.apply()
    }

    /**
     * 실제로 동작할 모드. 캠페인이 꺼져 있으면 메신저 전용이고,
     * 켜져 있으면 저장된 감연(reduce)/금연(quit) 구분을 따른다.
     * +1/-1·페이스메이커·기록 감연 요소는 이 값이 메신저 전용이
     * 아닐 때만 나타난다.
     */
    fun quitMode(ctx: Context): QuitMode =
        QuitDomain.effectiveMode(campaignOn(ctx), quitSp(ctx).getString("mode", null))

    /**
     * 감연/금연 구분을 고르면 캠페인도 함께 켜지고, 메신저 전용을
     * 고르면(가져오기 등) 캠페인만 꺼진다. 메신저 전용으로 바꿀 때
     * 감연/금연 구분은 덮지 않아 다시 켤 때 복원된다.
     */
    fun setQuitMode(ctx: Context, mode: QuitMode) {
        val edit = quitSp(ctx).edit()
        when (mode) {
            QuitMode.REDUCE ->
                edit.putString("mode", "reduce").putBoolean("campaignOn", true)
            QuitMode.QUIT ->
                edit.putString("mode", "quit").putBoolean("campaignOn", true)
            QuitMode.MESSENGER -> edit.putBoolean("campaignOn", false)
        }
        edit.apply()
    }

    /**
     * 날짜별 +1 시각 목록. 날짜가 있으면 기록된 날(빈 목록=기록된 0).
     * 저장 문자열이 그대로면 파싱 결과를 재사용한다(tick·패널 갱신 비용 절감).
     */
    fun quitRecords(ctx: Context): QuitRecords {
        val raw = quitSp(ctx).getString("records", null) ?: return emptyMap()
        if (raw == quitRecordsRaw) quitRecordsCache?.let { return it }
        val parsed = runCatching {
            val obj = org.json.JSONObject(raw)
            val out = mutableMapOf<String, List<Long>>()
            obj.keys().forEach { date ->
                val arr = obj.optJSONArray(date)
                out[date] = if (arr == null) emptyList()
                else (0 until arr.length()).map { arr.optLong(it) }.filter { it > 0L }.sorted()
            }
            out as QuitRecords
        }.getOrDefault(emptyMap())
        quitRecordsRaw = raw
        quitRecordsCache = parsed
        return parsed
    }

    fun setQuitRecords(ctx: Context, records: QuitRecords) {
        val obj = org.json.JSONObject()
        records.forEach { (date, times) ->
            val arr = org.json.JSONArray()
            times.forEach { arr.put(it) }
            obj.put(date, arr)
        }
        val raw = obj.toString()
        quitRecordsRaw = raw
        quitRecordsCache = records
        quitSp(ctx).edit().putString("records", raw).apply()
    }

    fun clearQuitRecords(ctx: Context) {
        quitRecordsRaw = null
        quitRecordsCache = null
        quitSp(ctx).edit().remove("records").apply()
    }

    /** 친구에게 오늘 개수 보이기. 기본 OFF(비공개). */
    fun shareCount(ctx: Context): Boolean = quitSp(ctx).getBoolean("shareCount", false)
    fun setShareCount(ctx: Context, v: Boolean) =
        quitSp(ctx).edit().putBoolean("shareCount", v).apply()

    /** 요즘의 나 페이스메이커 표시. 기본 ON, 감연 캠페인을 켰을 때만 의미가 있다. */
    fun pacemakerOn(ctx: Context): Boolean = quitSp(ctx).getBoolean("pacemakerOn", true)
    fun setPacemakerOn(ctx: Context, v: Boolean) =
        quitSp(ctx).edit().putBoolean("pacemakerOn", v).apply()

    /**
     * 요즘의 나 이름표만 따로 숨기기. 기본 ON.
     * 이름표("요즘의 나") 자체가 감연 사용을 암시할 수 있어 전역 이름표
     * 토글과 별도로 끌 수 있게 한다. 끄면 이름표 탭 말풍선도 함께 쉰다.
     */
    fun pacemakerNameplate(ctx: Context): Boolean =
        quitSp(ctx).getBoolean("pacemakerNameplate", true)
    fun setPacemakerNameplate(ctx: Context, v: Boolean) =
        quitSp(ctx).edit().putBoolean("pacemakerNameplate", v).apply()

    /** 페이스메이커가 처음 나타나는 날 미니 패널 설명 한 줄을 보여줬는지. */
    fun pacemakerIntroShown(ctx: Context): Boolean =
        quitSp(ctx).getBoolean("pacemakerIntroShown", false)
    fun setPacemakerIntroShown(ctx: Context) =
        quitSp(ctx).edit().putBoolean("pacemakerIntroShown", true).apply()

    /** 가림 모드: 개수 행·발자국·개수 칩을 숨기고 페이스메이커도 기본 숨긴다. */
    fun coverMode(ctx: Context): Boolean = quitSp(ctx).getBoolean("coverMode", false)
    fun setCoverMode(ctx: Context, v: Boolean) =
        quitSp(ctx).edit().putBoolean("coverMode", v).apply()

    /** 가림 중에도 요즘의 나를 보이게 할지. 기본 숨김. */
    fun coverShowPacemaker(ctx: Context): Boolean =
        quitSp(ctx).getBoolean("coverShowPacemaker", false)
    fun setCoverShowPacemaker(ctx: Context, v: Boolean) =
        quitSp(ctx).edit().putBoolean("coverShowPacemaker", v).apply()

    // ---------- 구버전 로컬 데이터 정리 ----------

    /**
     * 제거된 기능이 남긴 로컬 저장값을 지운다. 서버에는 저장된 적이
     * 없어 기기에서 지우는 것으로 끝난다. 여러 번 불러도 안전하다.
     */
    fun purgeLegacyLocalData(ctx: Context) {
        sp(ctx).edit()
            .remove("guestVariant").remove("guestColor")
            .remove("guestName").remove("guestLine")
            .remove("guestArrivedAt")
            .apply()
    }

    // ---------- 숨은 친밀감 (수치 표시 없음, 줄어들지 않음) ----------

    /**
     * 주민별 상호작용 횟수. 화면 어디에도 숫자로 보여주지 않고,
     * 오래 안 와도 줄어들지 않는다(부재를 벌주지 않는다).
     */
    fun intimacyCount(ctx: Context, residentName: String): Int =
        sp(ctx).getInt("intimacy_$residentName", 0)

    fun addIntimacy(ctx: Context, residentName: String) {
        val next = intimacyCount(ctx, residentName) + 1
        sp(ctx).edit().putInt("intimacy_$residentName", next).apply()
    }

    // ---------- 표시 그룹 캐시 (오프라인·재시작 복원) ----------
    //
    // 마지막으로 서버에서 받은 그룹 목록을 그대로 저장해, 오프라인이거나
    // 서비스를 다시 시작해도 표시 그룹 멤버를 마지막 상태로 띄울 수 있게 한다.
    // 그룹코드는 저장하지 않는다. 개수 정보도 들어 있지 않다.
    // 활동은 공유를 켠 멤버의 문구만 서버가 내려준 그대로 캐시된다.

    fun saveGroupCache(ctx: Context, groups: List<MorakGroup>) {
        val arr = org.json.JSONArray()
        groups.forEach { arr.put(Auth.groupToJson(it)) }
        sp(ctx).edit()
            .putString("groupCache", arr.toString())
            .putLong("groupCacheAt", System.currentTimeMillis())
            .apply()
    }

    fun groupCache(ctx: Context): List<MorakGroup> {
        val raw = sp(ctx).getString("groupCache", null) ?: return emptyList()
        return runCatching {
            val arr = org.json.JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                arr.optJSONObject(i)?.let { Auth.parseGroup(it) }
            }.filter { it.id.isNotBlank() }
        }.getOrDefault(emptyList())
    }

    /** 캐시를 받은 시각(ms). 없으면 0. */
    fun groupCacheAt(ctx: Context): Long = sp(ctx).getLong("groupCacheAt", 0L)

    /** 채팅 보낼 그룹 하나(표시 2개여도 선택한 그룹에만 보낸다). */
    fun selectedChatGroupId(ctx: Context): String? =
        sp(ctx).getString("selectedChatGroupId", null)?.takeIf { it.isNotBlank() }

    fun setSelectedChatGroupId(ctx: Context, groupId: String) {
        sp(ctx).edit().putString("selectedChatGroupId", groupId).apply()
    }

    // ---------- 채팅 재전송 큐 (서버 파생, 로그아웃 시 삭제) ----------

    /** 전송 실패해 재시도를 기다리는 채팅. 앱을 껐다 켜도 남는다. */
    fun pendingChats(ctx: Context): List<PendingChat> =
        ChatOutboxLogic.decode(sp(ctx).getString("pendingChats", null))

    fun setPendingChats(ctx: Context, items: List<PendingChat>) {
        val edit = sp(ctx).edit()
        if (items.isEmpty()) edit.remove("pendingChats")
        else edit.putString("pendingChats", ChatOutboxLogic.encode(items))
        edit.apply()
    }

    /**
     * 로그아웃 정리: 서버에서 파생된 로컬 데이터를 지운다.
     * - 그룹 캐시·이벤트 커서·적용 중인 커스텀 캐릭터(계정 전용)
     * - 대화 기록(상대 메시지·첨부 메타 포함)과 재전송 큐
     * - 그룹 멤버 캐릭터의 고정 위치·순서·숨김 표시
     * - 못 보낸 프로필/활동 동기화 표시(다음 계정에 넘어가지 않게)
     *
     * 본인 로컬 기록은 유지한다: 감연 기록(morakmorak_quit 전체),
     * 내 캐릭터 종류·색·이름표, 주민 친밀감·상호작용 outbox,
     * 에디터 임시 저장, 각종 표시 설정.
     * 첨부 원본 캐시 파일은 [AttachmentCache.clearAll]이 따로 지운다.
     */
    fun clearServerDerivedData(ctx: Context) {
        chatRaw = null
        chatCache = null
        val prefs = sp(ctx)
        // 그룹 멤버 키가 섞인 로컬 배치 값에서 그룹 몫만 걷어낸다.
        val keptPins = pins(ctx).filterKeys { !GroupLogic.isGroupActorKey(it) }
        val keptOrder = order(ctx).filter { !GroupLogic.isGroupActorKey(it) }
        val keptHidden = hiddenChars(ctx)
            .filter { !GroupLogic.isGroupActorKey(it) }.toSet()
        prefs.edit()
            .remove("groupCache").remove("groupCacheAt")
            .remove("groupEventCursor")
            .remove("appliedCustom")
            .remove("chatHistory")
            .remove("pendingChats")
            .remove("profileSyncDirty")
            .remove("activitySyncDirty")
            .putString(
                "pins",
                keptPins.entries.joinToString(";") {
                    "${it.key}:${it.value.first}:${it.value.second}"
                },
            )
            .putString("order", keptOrder.joinToString(","))
            .putStringSet("hiddenChars", keptHidden)
            .apply()
    }

    /** 로그아웃 정리(옛 이름). [clearServerDerivedData]와 같다. */
    fun clearGroupCache(ctx: Context) = clearServerDerivedData(ctx)

    /**
     * 이벤트 폴링 커서(마지막으로 처리한 이벤트 id).
     * -1이면 아직 초기화 전이라 첫 폴링에서는 과거 이벤트를 재생하지 않고
     * 커서만 최신으로 맞춘다.
     */
    fun groupEventCursor(ctx: Context): Long = sp(ctx).getLong("groupEventCursor", -1L)
    fun setGroupEventCursor(ctx: Context, v: Long) =
        sp(ctx).edit().putLong("groupEventCursor", v).apply()
}
