package com.morakmorak.overlay

/**
 * 그룹 표시 규칙 중 Android·네트워크에 의존하지 않는 순수 판정 모음.
 * 데이터 클래스(MorakGroup 등)는 Auth.kt에 있고, 여기서는 그 값만 다룬다.
 *
 * 규칙:
 * - 그룹 정원은 본인 포함 5명(초대는 최대 4명).
 * - 오버레이에 표시하는 그룹은 최대 2개.
 * - 표시 그룹이 겹쳐 같은 사람이 두 그룹에 있어도 캐릭터는 한 명만 띄우고,
 *   이름표에 두 그룹명을 함께 보여 구분한다.
 */
object GroupLogic {

    /** 그룹 정원(본인 포함). */
    const val CAPACITY: Int = 5

    /** 초대할 수 있는 최대 인원(정원에서 본인 제외). */
    const val MAX_INVITEES: Int = CAPACITY - 1

    /** 오버레이에 동시에 표시할 수 있는 그룹 수 상한. */
    const val MAX_VISIBLE_GROUPS: Int = 2

    /** 그룹 멤버 캐릭터의 내부 키 접두사. 주민 이름·손님 키와 겹치지 않는다. */
    const val ACTOR_KEY_PREFIX: String = "__group__"

    /** 사용자 id -> 오버레이 캐릭터 내부 키. 고정 위치 저장 형식(콜론 구분)을 깨지 않게 정리한다. */
    fun actorKey(userId: String): String =
        ACTOR_KEY_PREFIX + userId.replace(Regex("[^A-Za-z0-9_-]"), "_")

    fun isGroupActorKey(key: String): Boolean = key.startsWith(ACTOR_KEY_PREFIX)

    /** 표시 중인 그룹 수. */
    fun visibleCount(groups: List<MorakGroup>): Int = groups.count { it.visible }

    /**
     * [groupId] 그룹을 표시로 켤 수 있는지.
     * 이미 표시 중이면 항상 가능하고, 새로 켜는 경우는 표시 그룹이
     * 상한(2개) 미만일 때만 가능하다. 끄는 것은 이 판정과 무관하게 항상 된다.
     */
    fun canTurnOn(groups: List<MorakGroup>, groupId: String): Boolean {
        val target = groups.firstOrNull { it.id == groupId } ?: return false
        if (target.visible) return true
        return visibleCount(groups) < MAX_VISIBLE_GROUPS
    }

    /** 표시 그룹 목록. 서버·캐시가 상한을 넘겨 보내도 앞의 2개까지만 쓴다. */
    fun visibleGroups(groups: List<MorakGroup>): List<MorakGroup> =
        groups.filter { it.visible }.take(MAX_VISIBLE_GROUPS)

    /**
     * 오버레이에 띄울 그룹 멤버 목록.
     * 표시 그룹(최대 2개)의 멤버 중 본인을 빼고, 같은 사람이 두 그룹에
     * 있으면 한 명으로 합쳐 소속 그룹 id·이름을 모두 모은다.
     * 순서는 그룹 순서, 그 안에서는 멤버 순서를 따른다.
     */
    fun displayMembers(groups: List<MorakGroup>, myId: String?): List<DisplayGroupMember> {
        val byId = LinkedHashMap<String, DisplayGroupMember>()
        for (group in visibleGroups(groups)) {
            for (member in group.members) {
                if (member.id.isBlank() || member.id == myId) continue
                val existing = byId[member.id]
                byId[member.id] = if (existing == null) {
                    DisplayGroupMember(
                        member = member,
                        groupIds = listOf(group.id),
                        groupNames = listOf(group.name),
                    )
                } else {
                    existing.copy(
                        // 최신 그룹 쪽 프로필(종류·색·상태)을 쓴다.
                        member = member,
                        groupIds = (existing.groupIds + group.id).distinct(),
                        groupNames = (existing.groupNames + group.name).distinct(),
                    )
                }
            }
        }
        return byId.values.toList()
    }

    /** 이름표 문구: "이름 · 그룹명" (두 그룹이면 "이름 · 그룹1/그룹2"). */
    fun nameplateText(display: DisplayGroupMember): String {
        val groups = display.groupNames.filter { it.isNotBlank() }
        return if (groups.isEmpty()) display.member.name
        else "${display.member.name} · ${groups.joinToString("/")}"
    }

    /** 상태 라벨. 서버 presence 값(online/away/offline)을 한국어로. */
    fun presenceLabel(presence: String): String = when (presence) {
        "online" -> "활동중"
        "away" -> "자리비움"
        else -> "오프라인"
    }

    /**
     * 서버 색상 문자열("#RRGGBB" 또는 "#AARRGGBB")을 ARGB 정수로.
     * 비었거나 읽을 수 없으면 0(종류 기본색).
     */
    fun parseColorArgb(raw: String?): Int {
        val hex = raw?.trim()?.removePrefix("#") ?: return 0
        val value = hex.toLongOrNull(16) ?: return 0
        return when (hex.length) {
            6 -> (0xFF000000L or value).toInt()
            8 -> value.toInt()
            else -> 0
        }
    }

    /** ARGB 정수를 서버 색상 문자열("#RRGGBB")로. 0(기본색)이면 null. */
    fun formatColorHex(argb: Int): String? {
        if (argb == 0) return null
        return "#%06X".format(argb and 0xFFFFFF)
    }

    /** 이벤트 시각 정규화: 초 단위면 ms로 바꾼다. 0 이하면 0. */
    fun normalizeEventTimeMs(raw: Long): Long = when {
        raw <= 0L -> 0L
        raw < 1_000_000_000_000L -> raw * 1000L
        else -> raw
    }

    /**
     * 그룹코드 만료 문구. 서버 값은 epoch ms 숫자(문자열로 올 수도 있음)이고,
     * ISO-8601 문자열이 와도 읽는다. 읽을 수 없으면 null이라 화면에
     * 원본 숫자 타임스탬프가 그대로 노출되지 않는다.
     * 예: "12월 26일까지", 해가 다르면 "2027년 1월 2일까지", 지났으면 "만료됨".
     */
    fun inviteExpiryLabel(
        raw: String?,
        nowMs: Long = System.currentTimeMillis(),
        zone: java.time.ZoneId = java.time.ZoneId.systemDefault(),
    ): String? {
        val text = raw?.trim()?.takeIf { it.isNotBlank() } ?: return null
        val expiresMs = text.toLongOrNull()?.let { normalizeEventTimeMs(it) }
            ?: runCatching { java.time.Instant.parse(text).toEpochMilli() }.getOrNull()
            ?: runCatching {
                java.time.OffsetDateTime.parse(text).toInstant().toEpochMilli()
            }.getOrNull()
            ?: return null
        if (expiresMs <= 0L) return null
        if (expiresMs <= nowMs) return "만료됨"
        val date = java.time.Instant.ofEpochMilli(expiresMs).atZone(zone).toLocalDate()
        val today = java.time.Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
        return if (date.year == today.year) {
            "${date.monthValue}월 ${date.dayOfMonth}일까지"
        } else {
            "${date.year}년 ${date.monthValue}월 ${date.dayOfMonth}일까지"
        }
    }
}
