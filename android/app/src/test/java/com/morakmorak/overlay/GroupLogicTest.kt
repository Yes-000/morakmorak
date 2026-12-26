package com.morakmorak.overlay

/**
 * 그룹 표시 규칙 테스트 (JUnit 없이 main으로 실행).
 * 실행: kotlinc -cp tools/sdk/platforms/android-34/android.jar \
 *         app/src/main/java/com/morakmorak/overlay/Auth.kt \
 *         app/src/main/java/com/morakmorak/overlay/GroupLogic.kt \
 *         app/src/main/java/com/morakmorak/overlay/PixelData.kt \
 *         app/src/main/java/com/morakmorak/overlay/Prefs.kt \
 *         app/src/main/java/com/morakmorak/overlay/QuitDomain.kt \
 *         app/src/main/java/com/morakmorak/overlay/NowPackage.kt \
 *         app/src/main/java/com/morakmorak/overlay/PresenceJudge.kt \
 *         app/src/main/java/com/morakmorak/overlay/OverlayLogic.kt \
 *         app/src/main/java/com/morakmorak/overlay/ProfileFileLogic.kt \
 *         app/src/test/java/com/morakmorak/overlay/GroupLogicTest.kt \
 *         -include-runtime -d /tmp/group-test.jar
 *       java -cp /tmp/group-test.jar:tools/sdk/platforms/android-34/android.jar \
 *         com.morakmorak.overlay.GroupLogicTestKt
 */
private var failures = 0
private var checks = 0

private fun check(name: String, cond: Boolean, detail: String = "") {
    checks++
    if (cond) {
        println("PASS $name")
    } else {
        failures++
        println("FAIL $name $detail")
    }
}

private fun checkEq(name: String, actual: Any?, expected: Any?) =
    check(name, actual == expected, "actual=$actual expected=$expected")

private fun member(
    id: String,
    name: String = id,
    activityShare: Boolean = false,
    activity: String? = null,
) = GroupMember(
    id = id, name = name, role = "member",
    characterVariant = "cushion", characterColor = 0, presence = "online",
    activityShare = activityShare, activity = activity,
)

private fun group(
    id: String,
    visible: Boolean,
    members: List<GroupMember> = emptyList(),
    name: String = id,
) = MorakGroup(
    id = id, name = name, ownerId = "me", role = "owner",
    memberCount = members.size, capacity = GroupLogic.CAPACITY,
    visible = visible, inviteCode = null, members = members,
)

fun main() {
    // --- 표시 2개 제한 ---
    val none = listOf(group("a", false), group("b", false), group("c", false))
    check("표시 0개면 켤 수 있다", GroupLogic.canTurnOn(none, "a"))
    val one = listOf(group("a", true), group("b", false), group("c", false))
    check("표시 1개면 두 번째를 켤 수 있다", GroupLogic.canTurnOn(one, "b"))
    val two = listOf(group("a", true), group("b", true), group("c", false))
    check("표시 2개면 세 번째를 켤 수 없다", !GroupLogic.canTurnOn(two, "c"))
    check("이미 표시 중이면 다시 켜도 된다", GroupLogic.canTurnOn(two, "a"))
    check("없는 그룹은 켤 수 없다", !GroupLogic.canTurnOn(two, "zzz"))
    checkEq("표시 개수", GroupLogic.visibleCount(two), 2)
    checkEq("정원 5명", GroupLogic.CAPACITY, 5)
    checkEq("초대 최대 4명", GroupLogic.MAX_INVITEES, 4)
    checkEq("표시 상한 2개", GroupLogic.MAX_VISIBLE_GROUPS, 2)

    // 서버·캐시가 3개를 표시로 보내도 앞의 2개까지만 쓴다.
    val three = listOf(group("a", true), group("b", true), group("c", true))
    checkEq(
        "표시 그룹은 최대 2개로 자른다",
        GroupLogic.visibleGroups(three).map { it.id },
        listOf("a", "b"),
    )

    // 채팅은 표시 2개여도 선택한 그룹 하나에만 간다.
    checkEq("선택한 그룹만", GroupLogic.selectedChatGroup(two, "b")?.id, "b")
    checkEq("선택 없으면 첫 그룹", GroupLogic.selectedChatGroup(two, null)?.id, "a")
    checkEq("없는 선택이면 첫 그룹", GroupLogic.selectedChatGroup(two, "zzz")?.id, "a")
    checkEq("표시 없으면 없음", GroupLogic.selectedChatGroup(none, "a")?.id, null)

    // --- 중복 제거 · 본인 제외 ---
    val g1 = group(
        "g1", true, name = "회사",
        members = listOf(member("me", "나"), member("u1", "지은"), member("u2", "민수")),
    )
    val g2 = group(
        "g2", true, name = "동네",
        members = listOf(member("me", "나"), member("u1", "지은"), member("u3", "하린")),
    )
    val hidden = group(
        "g3", false, name = "숨김",
        members = listOf(member("u4", "태오")),
    )
    val display = GroupLogic.displayMembers(listOf(g1, g2, hidden), myId = "me")
    checkEq(
        "본인 제외 + 중복 제거 + 숨긴 그룹 제외",
        display.map { it.member.id },
        listOf("u1", "u2", "u3"),
    )
    val jieun = display.first { it.member.id == "u1" }
    checkEq("겹친 멤버의 소속 그룹 id", jieun.groupIds, listOf("g1", "g2"))
    checkEq("겹친 멤버의 소속 그룹 이름", jieun.groupNames, listOf("회사", "동네"))
    checkEq(
        "이름표에 두 그룹명 표시",
        GroupLogic.nameplateText(jieun, showGroupName = true),
        "지은 · 회사/동네",
    )
    checkEq(
        "한 그룹 멤버 이름표",
        GroupLogic.nameplateText(display.first { it.member.id == "u2" }, showGroupName = true),
        "민수 · 회사",
    )
    checkEq(
        "표시 그룹이 없으면 멤버 없음",
        GroupLogic.displayMembers(listOf(hidden), myId = "me"),
        emptyList<DisplayGroupMember>(),
    )
    checkEq(
        "myId가 없으면 전원 표시(본인 판정 불가)",
        GroupLogic.displayMembers(listOf(g1), myId = null).map { it.member.id },
        listOf("me", "u1", "u2"),
    )

    // --- 활동 공유 멤버 값 유지(표시는 탭했을 때만) ---
    val activityGroup = group(
        "ga", true, name = "회사",
        members = listOf(
            member("me", "나"),
            member("u9", "하린", activityShare = true, activity = "문서 작업 중"),
            member("u10", "태오", activityShare = false, activity = null),
        ),
    )
    val activityDisplay = GroupLogic.displayMembers(
        listOf(activityGroup), myId = "me",
    )
    checkEq(
        "활동 공유 켠 멤버 문구 유지",
        activityDisplay.first { it.member.id == "u9" }.member.activity,
        "문서 작업 중",
    )
    checkEq(
        "활동 공유 꺼진 멤버는 문구 없음",
        activityDisplay.first { it.member.id == "u10" }.member.activity,
        null,
    )

    // --- 내부 키 ---
    checkEq("그룹 키 접두사", GroupLogic.actorKey("u1"), "__group__u1")
    check("그룹 키 판정", GroupLogic.isGroupActorKey("__group__u1"))
    check("주민 이름은 그룹 키 아님", !GroupLogic.isGroupActorKey("서연"))
    check(
        "콜론이 든 id도 고정 저장 형식을 깨지 않는다",
        ":" !in GroupLogic.actorKey("a:b:c"),
    )

    // --- 색상 변환 ---
    checkEq("hex 색상 파싱", GroupLogic.parseColorArgb("#FDEEDA"), 0xFFFDEEDA.toInt())
    checkEq("대문자/소문자 무관", GroupLogic.parseColorArgb("#fdeeda"), 0xFFFDEEDA.toInt())
    checkEq("null 색상은 기본색 0", GroupLogic.parseColorArgb(null), 0)
    checkEq("빈 색상은 기본색 0", GroupLogic.parseColorArgb(""), 0)
    checkEq("잘못된 색상은 기본색 0", GroupLogic.parseColorArgb("#xyz"), 0)
    checkEq("ARGB -> hex", GroupLogic.formatColorHex(0xFFFDEEDA.toInt()), "#FDEEDA")
    checkEq("기본색 0 -> null", GroupLogic.formatColorHex(0), null)

    // --- 이벤트 시각 정규화 ---
    checkEq("초 단위는 ms로", GroupLogic.normalizeEventTimeMs(1_700_000_000L), 1_700_000_000_000L)
    checkEq("ms 단위는 그대로", GroupLogic.normalizeEventTimeMs(1_700_000_000_000L), 1_700_000_000_000L)
    checkEq("0은 0", GroupLogic.normalizeEventTimeMs(0L), 0L)

    // --- 그룹코드 마스킹 (고정 코드, 중간 ** ) ---
    checkEq("6자 코드는 AB**YZ", GroupLogic.maskInviteCode("ABCXYZ"), "AB**YZ")
    checkEq("긴 코드도 앞2 뒤2만", GroupLogic.maskInviteCode("ABCDEFGH"), "AB**GH")
    checkEq("5자 코드", GroupLogic.maskInviteCode("ABCDE"), "AB**DE")
    checkEq("4자 코드는 더 가린다", GroupLogic.maskInviteCode("ABCD"), "A**D")
    checkEq("3자 코드", GroupLogic.maskInviteCode("ABC"), "A**")
    checkEq("짧은 코드는 전부 가린다", GroupLogic.maskInviteCode("AB"), "**")
    checkEq("null 코드는 문구 없음", GroupLogic.maskInviteCode(null), null)
    checkEq("빈 코드는 문구 없음", GroupLogic.maskInviteCode("  "), null)
    checkEq("공백은 다듬는다", GroupLogic.maskInviteCode(" ABCXYZ "), "AB**YZ")

    println("---")
    println("$checks checks, $failures failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
