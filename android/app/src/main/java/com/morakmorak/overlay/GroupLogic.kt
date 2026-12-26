package com.morakmorak.overlay

/**
 * 그룹 표시 규칙 중 Android·네트워크에 의존하지 않는 순수 판정 모음.
 * 데이터 클래스(MorakGroup 등)는 Auth.kt에 있고, 여기서는 그 값만 다룬다.
 *
 * 규칙:
 * - 그룹 정원은 본인 포함 5명(초대는 최대 4명).
 * - 오버레이에 표시하는 그룹은 최대 2개.
 * - 그룹코드는 고정 평문이라 만료·재발급·폐기가 없고, 화면에는 마스킹해 보여준다.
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

    /** 그룹 멤버 캐릭터의 내부 키 접두사. 주민 이름과 겹치지 않는다. */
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

    /** 채팅 보낼 그룹 하나: 선택한 표시 그룹, 없으면 첫 표시 그룹. */
    fun selectedChatGroup(groups: List<MorakGroup>, selectedId: String?): MorakGroup? {
        val shown = visibleGroups(groups)
        return shown.firstOrNull { it.id == selectedId } ?: shown.firstOrNull()
    }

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

    /** 이름표 문구: 기본 닉네임만. showGroupName이면 "이름 · 그룹명". */
    fun nameplateText(display: DisplayGroupMember, showGroupName: Boolean = false): String {
        if (!showGroupName) return display.member.name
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
     * 그룹코드 마스킹 표시: 앞 2자 + "**" + 뒤 2자(예: AB**YZ).
     * 코드가 짧아 앞뒤가 겹치면 더 가린다. 빈 코드는 null이라
     * 화면에 가짜 코드를 만들지 않는다. 복사는 원본으로 한다.
     */
    fun maskInviteCode(code: String?): String? {
        val text = code?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return when {
            text.length >= 5 -> text.take(2) + "**" + text.takeLast(2)
            text.length == 4 -> text.take(1) + "**" + text.takeLast(1)
            text.length == 3 -> text.take(1) + "**"
            else -> "**"
        }
    }
}
