package com.morakmorak.overlay

import android.content.Context
import java.util.concurrent.Executors

/**
 * 활동 공유 서버 동기화(PUT /me/activity) 단일 통로.
 *
 * 앱을 빠르게 오가면 동기화 요청이 겹칠 수 있어, 전용 스레드에서
 * 순서대로 보내고 마지막으로 요청된 값만 최종 상태가 되게 한다.
 * 이미 서버에 보낸 값과 같으면 다시 보내지 않으며(force 제외),
 * 실패하면 dirty를 남겨 다음 폴링/새로고침에서 다시 보낸다.
 * 오버레이 서비스와 메인 화면이 같은 통로를 써서 서로 덮지 않는다.
 */
object ActivitySyncer {
    private val executor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "morak-activity-sync").apply { isDaemon = true }
    }
    private val lock = Any()

    /** 마지막으로 서버 확인까지 끝난 (share, activity). 모르면 null. */
    private var confirmed: Pair<Boolean, String?>? = null

    /** 가장 최근에 요청된 값. 대기 중 요청은 이 값으로 합쳐진다. */
    private var latestRequested: Pair<Boolean, String?>? = null
    private var generation = 0L

    /**
     * 원하는 활동 상태를 서버에 맞춘다. 로그인 중이 아니면 아무것도
     * 하지 않는다(로그인 뒤 동기화가 현재 값을 다시 보낸다).
     * [onFailure]는 백그라운드 스레드에서 호출되니 UI는 호출 쪽에서
     * 메인 스레드로 넘길 것.
     */
    fun request(
        context: Context,
        share: Boolean,
        activity: String?,
        force: Boolean = false,
        onFailure: (() -> Unit)? = null,
    ) {
        if (Auth.loadUser(context) == null) return
        val desired = share to if (share) {
            activity?.trim()?.takeIf { it.isNotBlank() }
                ?.take(AutoActivityLogic.MAX_ACTIVITY_LENGTH)
        } else {
            null
        }
        val appContext = context.applicationContext
        synchronized(lock) {
            if (!force && desired == confirmed && desired == latestRequested) {
                // 이미 서버에 있는 값이다. 호출 쪽이 남긴 dirty도 정리한다.
                Prefs.setActivitySyncDirty(appContext, false)
                return
            }
            latestRequested = desired
            generation++
            val myGeneration = generation
            Prefs.setActivitySyncDirty(appContext, true)
            executor.execute {
                // 더 새 요청이 뒤에 있으면 이 값은 보내지 않고 건너뛴다.
                synchronized(lock) {
                    if (myGeneration != generation) return@execute
                    if (!force && desired == confirmed) {
                        Prefs.setActivitySyncDirty(appContext, false)
                        return@execute
                    }
                }
                val ok = runCatching {
                    Auth.updateMyActivity(appContext, desired.first, desired.second)
                }.isSuccess
                synchronized(lock) {
                    if (ok) {
                        confirmed = desired
                        if (myGeneration == generation) {
                            Prefs.setActivitySyncDirty(appContext, false)
                        }
                    } else if (myGeneration == generation) {
                        // 실패한 값은 확인된 것으로 치지 않는다. dirty를
                        // 남기고, 다음 재시도가 같은 값을 다시 보낼 수
                        // 있게 latestRequested를 비운다.
                        latestRequested = null
                        Prefs.setActivitySyncDirty(appContext, true)
                    }
                }
                if (!ok && myGeneration == generation) onFailure?.invoke()
            }
        }
    }

    /** 로그아웃 등으로 서버 상태와의 연결을 끊을 때 확인 기록을 비운다. */
    fun reset() {
        synchronized(lock) {
            confirmed = null
            latestRequested = null
            generation++
        }
    }
}
