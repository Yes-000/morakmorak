package com.morakmorak.overlay

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

/**
 * 인앱 문의하기: 서버 수집 없이 사용자 메일 앱으로 여는 mailto.
 * 제목·본문에 앱 버전과 플랫폼(Android 버전)만 자동으로 넣는다.
 * 계정·기록·기기 모델 같은 식별자는 넣지 않으며, 본문은 보내기
 * 전에 사용자가 지우거나 고칠 수 있다(데이터 안전 양식 변경이
 * 필요 없는 이유). 웹·데스크톱 contact 모듈과 같은 문구를 쓴다.
 */
object ContactLogic {
    const val CONTACT_EMAIL = "minminy1346@gmail.com"

    /** 문의 메일 제목. 버전·플랫폼이 비면 그 항목만 뺀다. */
    fun subject(version: String, platform: String): String {
        val parts = listOf(
            version.trim().takeIf { it.isNotEmpty() }?.let { "v$it" },
            platform.trim().takeIf { it.isNotEmpty() },
        ).filterNotNull()
        return if (parts.isEmpty()) "[UnM 문의]" else "[UnM 문의] ${parts.joinToString(" · ")}"
    }

    /** 문의 메일 본문 틀. 자동 포함 정보는 버전·플랫폼뿐이다. */
    fun body(version: String, platform: String): String = listOf(
        "문의 내용을 적어 주세요.",
        "",
        "",
        "---",
        "앱 버전: ${version.trim().ifEmpty { "알 수 없음" }}",
        "플랫폼: ${platform.trim().ifEmpty { "알 수 없음" }}",
        "(위 두 줄은 답변에 도움이 되도록 자동으로 넣었어요. 지워도 돼요.)",
    ).joinToString("\n")

    /** 플랫폼 표기: "Android 14"처럼 OS 버전까지만 적는다(기기 모델 제외). */
    fun platformLabel(release: String?): String {
        val r = release?.trim().orEmpty()
        return if (r.isEmpty()) "Android" else "Android $r"
    }

    /**
     * 메일 앱으로 문의 작성 화면을 연다. 메일 앱이 없으면 false를
     * 돌려 호출부가 주소 안내를 띄운다. 오버레이(서비스)에서도
     * 부를 수 있게 NEW_TASK를 붙인다.
     */
    fun openContactMail(context: Context): Boolean {
        val version = Updater.currentVersionName(context)
        val platform = platformLabel(Build.VERSION.RELEASE)
        val intent = Intent(Intent.ACTION_SENDTO).apply {
            data = Uri.parse("mailto:$CONTACT_EMAIL")
            putExtra(Intent.EXTRA_SUBJECT, subject(version, platform))
            putExtra(Intent.EXTRA_TEXT, body(version, platform))
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching { context.startActivity(intent) }.isSuccess
    }
}
