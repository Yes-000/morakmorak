package com.morakmorak.overlay

import android.app.Activity
import android.app.AlertDialog

/**
 * Play 정책용 prominent disclosure(앱 내 사전 고지).
 *
 * 사용정보 접근·알림 접근처럼 민감한 권한은 시스템 설정으로
 * 보내기 전에, 앱 안에서 무엇을 왜 읽고 누구에게 보이는지를
 * 먼저 설명하고 사용자의 명시적 동의를 받아야 한다.
 * 개인정보처리방침에만 적어 두는 것으로는 부족하다.
 *
 * 고지 문구는 실제 동작과 같아야 한다:
 * - 사용정보 접근: 지금 앞에 있는 앱 이름 판정. 활동 공유를 켠
 *   경우에만 "○○ 하는 중" 문구가 서버를 거쳐 그룹 멤버에게
 *   보이고(캐릭터를 눌렀을 때만), 특정 앱에서 숨기기는 기기
 *   안에서만 쓴다. 공유가 꺼져 있으면 서버로 보내지 않는다.
 * - 알림 접근: 미디어 세션(재생 중인 곡·영상 제목) 조회 자격용.
 *   알림 내용은 읽지 않고, 상위 공유와 세부 눈이 모두 켜진
 *   경우에만 제목을 읽어 그룹 멤버에게 보인다.
 */
object PermissionDisclosure {

    enum class Kind { USAGE_ACCESS, NOTIFICATION_ACCESS }

    fun title(kind: Kind): String = when (kind) {
        Kind.USAGE_ACCESS -> "사용정보 접근을 켜기 전에"
        Kind.NOTIFICATION_ACCESS -> "알림 접근을 켜기 전에"
    }

    fun body(kind: Kind): String = when (kind) {
        Kind.USAGE_ACCESS ->
            "UnM이 지금 앞에 있는 앱의 이름과 사용 시각을 읽을 수 있게 돼요.\n\n" +
                "· 활동 공유를 켠 경우에만 \"카카오톡 하는 중\" 같은 문구가 " +
                "서버를 거쳐 그룹 멤버에게 보여요. 멤버가 내 캐릭터를 " +
                "눌렀을 때만 뜨고, 항상 표시되지는 않아요.\n" +
                "· 특정 앱에서 캐릭터 숨기기는 이 기기 안에서만 써요.\n" +
                "· 활동 공유가 꺼져 있으면 앱 이름은 서버로 보내지 않아요.\n" +
                "· 읽은 정보를 광고나 판매에 쓰지 않아요.\n\n" +
                "다음 화면에서 UnM의 사용정보 접근을 직접 켜야 동작해요. " +
                "언제든 시스템 설정에서 끌 수 있어요."
        Kind.NOTIFICATION_ACCESS ->
            "UnM이 재생 중인 곡·영상 제목을 읽을 수 있게 돼요. " +
                "Android에서는 미디어 세션을 읽으려면 알림 접근 권한이 필요해요.\n\n" +
                "· 알림 내용은 읽지 않아요. 곡·영상 제목만 읽어요.\n" +
                "· 활동 공유와 세부 활동 보이기(눈)가 모두 켜진 경우에만 " +
                "읽고, 그때만 제목이 서버를 거쳐 그룹 멤버에게 보여요.\n" +
                "· 눈을 감거나 공유를 끄면 읽지도, 보내지도 않아요.\n" +
                "· 읽은 정보를 광고나 판매에 쓰지 않아요.\n\n" +
                "다음 화면에서 UnM의 알림 접근을 직접 켜야 동작해요. " +
                "언제든 시스템 설정에서 끌 수 있어요."
    }

    /** 동의 버튼 문구. 무엇을 여는지 그대로 말한다. */
    fun confirmLabel(kind: Kind): String = when (kind) {
        Kind.USAGE_ACCESS -> "이해했어요, 사용정보 접근 설정 열기"
        Kind.NOTIFICATION_ACCESS -> "이해했어요, 알림 접근 설정 열기"
    }

    const val CANCEL_LABEL: String = "취소"

    /**
     * 액티비티에서 고지 다이얼로그를 띄운다. 동의한 경우에만
     * [onConfirm]이 불린다(그 안에서 시스템 설정을 연다).
     */
    fun show(activity: Activity, kind: Kind, onConfirm: () -> Unit) {
        AlertDialog.Builder(activity)
            .setTitle(title(kind))
            .setMessage(body(kind))
            .setPositiveButton(confirmLabel(kind)) { _, _ -> onConfirm() }
            .setNegativeButton(CANCEL_LABEL, null)
            .show()
    }
}
