package com.morakmorak.overlay

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * 미디어 세션에서 세부 활동(지금 재생 중인 곡·영상 제목과 링크)을
 * 읽는 선택 기능.
 *
 * Android에서 다른 앱의 미디어 세션을 읽으려면 알림 접근 권한이
 * 필요하다. 사용자가 시스템 설정에서 직접 켠 경우에만 동작하고,
 * 알림 내용 자체는 읽지 않는다(아래 리스너는 빈 구현이다).
 * 호출 쪽은 상위 공유와 눈 토글이 모두 켜진 경우에만 [current]를
 * 불러야 한다 — 눈이 감겨 있으면 세션도 읽지 않는다.
 */
class MediaListenerService : NotificationListenerService() {
    // 알림 내용은 읽지 않는다. 이 서비스는 미디어 세션 조회 자격용이다.
    override fun onNotificationPosted(sbn: StatusBarNotification?) = Unit
    override fun onNotificationRemoved(sbn: StatusBarNotification?) = Unit
}

object MediaDetail {
    data class Current(
        val detailText: String,
        val detailUrl: String?,
        val packageName: String,
    )

    private fun component(context: Context): ComponentName =
        ComponentName(context, MediaListenerService::class.java)

    /** 알림 접근(미디어 세션 조회 자격)이 켜져 있는지. */
    fun hasAccess(context: Context): Boolean {
        val enabled = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners",
        ) ?: return false
        val flat = component(context).flattenToString()
        val shortFlat = component(context).flattenToShortString()
        return enabled.split(':').any { it == flat || it == shortFlat }
    }

    /** 시스템 알림 접근 설정 화면으로 가는 인텐트. */
    fun settingsIntent(): Intent =
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /**
     * 지금 재생 중인 미디어 세션의 세부. 권한이 없거나 재생 중인
     * 세션이 없으면 null이다. 링크는 메타데이터에 실제 주소가 실린
     * 경우에만 돌려준다(대부분의 앱은 제목만 준다 — 그때는 호출
     * 쪽이 이름 검색 링크로 폴백한다).
     */
    fun current(context: Context): Current? {
        if (!hasAccess(context)) return null
        return runCatching {
            val manager = context.getSystemService(Context.MEDIA_SESSION_SERVICE)
                as MediaSessionManager
            val controllers = manager.getActiveSessions(component(context))
            val playing = controllers.firstOrNull { controller ->
                val state = controller.playbackState?.state
                state == PlaybackState.STATE_PLAYING ||
                    state == PlaybackState.STATE_BUFFERING
            } ?: return null
            val metadata = playing.metadata ?: return null
            val title = metadata.getString(MediaMetadata.METADATA_KEY_TITLE)
                ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
            val artist = metadata.getString(MediaMetadata.METADATA_KEY_ARTIST)
                ?: metadata.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
            val text = AutoActivityLogic.mediaDetailText(
                title, artist, playing.packageName ?: "",
            ) ?: return null
            val uri = metadata.getString(MediaMetadata.METADATA_KEY_MEDIA_URI)
            Current(
                detailText = text,
                detailUrl = AutoActivityLogic.validDetailUrl(uri),
                packageName = playing.packageName ?: "",
            )
        }.getOrNull()
    }
}
