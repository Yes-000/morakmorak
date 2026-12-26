package com.morakmorak.overlay

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * 인앱 업데이트.
 * 업데이트 서버는 웹 배포(morakmorak.pages.dev)의 version.json + morakmorak.apk.
 * 새 버전을 낼 때는 그 두 파일만 교체하면 된다.
 * 네트워크 실패는 조용히 무시한다(콜백에 null).
 *
 * 다운로드 검증([UpdatePolicy]): apkUrl은 HTTPS + 호스트 허용목록
 * (morakmorak.pages.dev) + .apk 경로만 허용하고, 리다이렉트는 매 단계
 * 같은 검증을 통과한 것만 최대 3회까지, 크기는 20MB 상한을 넘으면
 * 중단한다. 서명이 기존 설치와 다르면 안드로이드가 설치를 거부한다.
 */
object Updater {
    private const val VERSION_URL = "https://morakmorak.pages.dev/version.json"
    private val main = Handler(Looper.getMainLooper())

    data class Info(
        val versionCode: Int,
        val versionName: String,
        val apkUrl: String,
        val notes: String,
        val sha256: String = "",
        val storeBuild: Boolean = false,
    )

    private const val PREFS = "unm_update_notice"
    private const val KEY_DIALOG_VERSION = "dialog_version_code"
    private const val KEY_DIALOG_AT = "dialog_shown_at"

    /** 자동 다이얼로그를 지금 띄워도 되는지 보고, 띄우면 기록한다. */
    fun claimUpdateDialog(context: Context, versionCode: Int): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val show = UpdatePolicy.shouldShowUpdateDialog(
            versionCode,
            prefs.getInt(KEY_DIALOG_VERSION, 0),
            prefs.getLong(KEY_DIALOG_AT, 0L),
            now,
        )
        if (show) {
            prefs.edit()
                .putInt(KEY_DIALOG_VERSION, versionCode)
                .putLong(KEY_DIALOG_AT, now)
                .apply()
        }
        return show
    }

    fun currentVersionCode(context: Context): Int = runCatching {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        if (Build.VERSION.SDK_INT >= 28) info.longVersionCode.toInt()
        else @Suppress("DEPRECATION") info.versionCode
    }.getOrDefault(0)

    fun currentVersionName(context: Context): String = runCatching {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
    }.getOrDefault("")

    /**
     * 스토어(Play) 빌드인지. 스토어 빌드는 자체 APK 업데이트를 하지 않지만
     * 실행 시 새 버전은 확인해 알리고, 버튼은 Play 스토어로 안내한다.
     * 직접배포 빌드(권한 선언 있음, Play 설치 아님)는 기존 동작 그대로다.
     */
    fun isStoreBuild(context: Context): Boolean = runCatching {
        val pm = context.packageManager
        @Suppress("DEPRECATION")
        val requested = pm.getPackageInfo(
            context.packageName, PackageManager.GET_PERMISSIONS,
        ).requestedPermissions?.toList()
        val installer = if (Build.VERSION.SDK_INT >= 30) {
            pm.getInstallSourceInfo(context.packageName).installingPackageName
        } else {
            @Suppress("DEPRECATION")
            pm.getInstallerPackageName(context.packageName)
        }
        UpdatePolicy.isStoreBuild(requested, installer)
    }.getOrDefault(false)

    /** Play 스토어의 이 앱 페이지로 보낸다. Play 앱이 없으면 웹으로 연다. */
    fun openStoreListing(context: Context): Boolean {
        val pkg = context.packageName
        val market = Intent(
            Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (runCatching { context.startActivity(market) }.isSuccess) return true
        val web = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("https://play.google.com/store/apps/details?id=$pkg"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching { context.startActivity(web) }.isSuccess
    }

    /**
     * 지금 설치 경로에서 받을 수 있는 새 버전이 있으면 Info를 돌려준다.
     * Play 빌드도 실행 시 확인하되, 심사 승인·게시된 storeVersionCode만
     * 알리고 버튼은 Play로 보낸다. 직접배포만 APK URL을 검증한다.
     */
    fun check(context: Context, callback: (Info?) -> Unit) {
        val appContext = context.applicationContext
        val storeBuild = isStoreBuild(appContext)
        Thread {
            val info = runCatching {
                // 캐시 때문에 옛 version.json을 보지 않게 쿼리를 붙인다
                val url = URL("$VERSION_URL?t=${System.currentTimeMillis()}")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("Cache-Control", "no-cache")
                }
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                val json = JSONObject(text)
                val availableCode = UpdatePolicy.availableVersionCode(
                    directVersionCode = json.optInt("versionCode", 0),
                    storeVersionCode = json.optInt("storeVersionCode", 0),
                    storeBuild = storeBuild,
                )
                Info(
                    versionCode = availableCode,
                    versionName = if (storeBuild) {
                        json.optString("storeVersionName")
                    } else {
                        json.optString("versionName")
                    },
                    apkUrl = json.optString("apkUrl"),
                    notes = if (storeBuild) {
                        json.optString("storeNotes")
                    } else {
                        json.optString("notes")
                    },
                    sha256 = json.optString("sha256").lowercase(),
                    storeBuild = storeBuild,
                )
            }.getOrNull()
            val newer = info?.takeIf {
                UpdatePolicy.hasNewerVersion(
                    currentVersionCode(appContext), it.versionCode,
                ) && (it.storeBuild || UpdatePolicy.isAllowedApkUrl(it.apkUrl))
            }
            main.post { callback(newer) }
        }.start()
    }

    /**
     * APK를 내려받아 설치 화면을 연다.
     * onProgress: 0~100 (메인 스레드). onError: 실패 사유 문구.
     * onReady: 다운로드가 끝나 설치 화면을 열기 직전(메인 스레드).
     * 설치 안내 문구는 이 콜백에서만 띄워야 한다 — 다운로드가 끝나기도
     * 전에 "설치를 눌러 주세요"가 뜨는 문제를 막는다.
     * 설치 확인 창은 안드로이드 정책상 사용자가 직접 눌러야 한다.
     */
    fun downloadAndInstall(
        context: Context,
        info: Info,
        onProgress: (Int) -> Unit,
        onError: (String) -> Unit,
        onReady: () -> Unit = {},
    ) {
        // 방어선: 스토어 빌드에서는 어떤 경로로도 자체 설치로 가지 않는다.
        if (isStoreBuild(context)) {
            onError("업데이트는 스토어에서 받아 주세요")
            return
        }
        if (!UpdatePolicy.isAllowedApkUrl(info.apkUrl)) {
            onError("업데이트 주소가 허용 목록에 없어 중단했어요")
            return
        }
        val appContext = context.applicationContext
        // "이 출처의 앱 설치 허용"이 꺼져 있으면 먼저 설정으로 보낸다
        if (Build.VERSION.SDK_INT >= 26 &&
            !appContext.packageManager.canRequestPackageInstalls()
        ) {
            runCatching {
                context.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${appContext.packageName}"),
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
            onError("설치 허용을 켠 뒤 업데이트 버튼을 다시 눌러 주세요")
            return
        }
        Thread {
            val result = runCatching {
                val dir = File(appContext.cacheDir, "update").apply { mkdirs() }
                val apk = File(dir, "morakmorak.apk")
                // 리다이렉트를 자동으로 따르지 않고 매 단계 검증한다.
                var url = info.apkUrl
                var redirects = 0
                while (true) {
                    val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 10000
                        readTimeout = 30000
                        instanceFollowRedirects = false
                    }
                    val code = conn.responseCode
                    if (code in 300..399) {
                        val next = UpdatePolicy.resolveRedirect(
                            url, conn.getHeaderField("Location"),
                        )
                        conn.disconnect()
                        if (next == null || ++redirects > UpdatePolicy.MAX_REDIRECTS) {
                            error("허용되지 않은 리다이렉트")
                        }
                        url = next
                        continue
                    }
                    if (code != HttpURLConnection.HTTP_OK) {
                        conn.disconnect()
                        error("HTTP $code")
                    }
                    val total = conn.contentLengthLong
                    if (UpdatePolicy.exceedsSizeLimit(total)) {
                        conn.disconnect()
                        error("APK가 크기 상한을 넘음")
                    }
                    var done = 0L
                    conn.inputStream.use { input ->
                        apk.outputStream().use { output ->
                            val buffer = ByteArray(64 * 1024)
                            var lastPercent = -1
                            while (true) {
                                val read = input.read(buffer)
                                if (read < 0) break
                                done += read
                                if (UpdatePolicy.downloadedTooMuch(done)) {
                                    error("APK가 크기 상한을 넘음")
                                }
                                output.write(buffer, 0, read)
                                if (total > 0) {
                                    val percent = (done * 100 / total).toInt()
                                    if (percent != lastPercent) {
                                        lastPercent = percent
                                        main.post { onProgress(percent) }
                                    }
                                }
                            }
                        }
                    }
                    if (done == 0L) error("빈 APK")
                    // version.json에 sha256이 있으면 해시가 일치할 때만 설치한다.
                    if (info.sha256.isNotEmpty()) {
                        val digest = java.security.MessageDigest.getInstance("SHA-256")
                        apk.inputStream().use { input ->
                            val buf = ByteArray(64 * 1024)
                            while (true) { val r = input.read(buf); if (r < 0) break; digest.update(buf, 0, r) }
                        }
                        val hex = digest.digest().joinToString("") { "%02x".format(it) }
                        if (hex != info.sha256) { apk.delete(); error("APK 해시 불일치") }
                    }
                    break
                }
                apk
            }
            main.post {
                result.onSuccess { apk ->
                    onReady()
                    launchInstall(appContext, apk, onError)
                }
                result.onFailure { onError("다운로드에 실패했어요. 네트워크를 확인해 주세요") }
            }
        }.start()
    }

    private fun launchInstall(context: Context, apk: File, onError: (String) -> Unit) {
        val uri = Uri.parse("content://${context.packageName}.apkprovider/morakmorak.apk")
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
            .onFailure { onError("설치 화면을 열지 못했어요") }
    }
}
