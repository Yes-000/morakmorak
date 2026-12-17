package com.morakmorak.overlay

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(32), dp(24), dp(24))
        }
        root.addView(TextView(this).apply {
            text = "모락모락"
            textSize = 28f
        })
        root.addView(TextView(this).apply {
            text = "결정은 미루고, 옆자리는 지킨다.\n캐릭터가 다른 앱 위에 떠서 화면 가장자리를 돌아다녀요."
            textSize = 15f
            setPadding(0, dp(8), 0, dp(16))
        })
        statusText = TextView(this).apply { textSize = 14f }
        root.addView(statusText)

        root.addView(Button(this).apply {
            text = "\"다른 앱 위에 표시\" 권한 허용하기"
            setOnClickListener { requestOverlayPermission() }
        })
        root.addView(Button(this).apply {
            text = "캐릭터 띄우기"
            setOnClickListener { startOverlay() }
        })
        root.addView(Button(this).apply {
            text = "캐릭터 내리기"
            setOnClickListener {
                stopService(Intent(this@MainActivity, OverlayService::class.java))
                toast("캐릭터를 내렸어요")
            }
        })

        root.addView(TextView(this).apply {
            text = "캐릭터 크기"
            setPadding(0, dp(20), 0, 0)
        })
        root.addView(SeekBar(this).apply {
            max = 2
            progress = Prefs.scale(this@MainActivity) - 2
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    Prefs.setScale(this@MainActivity, p + 2)
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {
                    toast("크기는 캐릭터를 다시 띄우면 반영돼요")
                }
            })
        })
        root.addView(Switch(this).apply {
            text = "이름표 표시"
            isChecked = Prefs.nameplate(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                Prefs.setNameplate(this@MainActivity, v)
                toast("이름표 설정은 다시 띄우면 반영돼요")
            }
        })
        root.addView(Switch(this).apply {
            text = "조용히 모드 (자동 말풍선·답장 끄기)"
            isChecked = Prefs.quiet(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setQuiet(this@MainActivity, v) }
        })
        root.addView(TextView(this).apply {
            text = "사용법: 내 캐릭터를 누르면 채팅 입력이 나오고, ⚙ 아이콘을 누르면 설정이 열려요. " +
                "입력창(⠿ 손잡이)과 ⚙ 아이콘은 드래그로 옮길 수 있어요.\n\n" +
                "레이어 한계: 안드로이드 오버레이는 항상 다른 앱보다 위에 떠요. " +
                "특정 앱 창 아래로 넣는 건 OS가 막아서 안 되고, 대신 설정에서 캐릭터끼리 " +
                "앞뒤 순서를 바꾸거나 특정 앱에서는 캐릭터를 숨길 수 있어요 " +
                "(사용 정보 접근 권한이 필요해요).\n\n" +
                "친구(서연·지호·민준)는 데모예요. 실제 친구와 실시간 채팅은 서버가 필요해 아직 안 돼요."
            textSize = 13f
            setPadding(0, dp(20), 0, 0)
            gravity = Gravity.START
        })
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        statusText.text = if (Settings.canDrawOverlays(this))
            "권한이 허용돼 있어요. \"캐릭터 띄우기\"를 누르세요."
        else
            "아직 권한이 없어요. 아래 버튼으로 허용해 주세요."
    }

    private fun requestOverlayPermission() {
        if (Settings.canDrawOverlays(this)) {
            toast("이미 허용돼 있어요")
            return
        }
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:$packageName"),
        )
        startActivity(intent)
    }

    private fun startOverlay() {
        if (!Settings.canDrawOverlays(this)) {
            toast("먼저 \"다른 앱 위에 표시\" 권한을 허용해 주세요")
            requestOverlayPermission()
            return
        }
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        val intent = Intent(this, OverlayService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent)
        else startService(intent)
        toast("캐릭터가 떴어요. 홈으로 나가 보세요")
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
