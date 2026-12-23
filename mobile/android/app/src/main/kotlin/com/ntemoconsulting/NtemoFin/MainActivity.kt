package com.ntemoconsulting.NtemoFin

import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterFragmentActivity

// FlutterFragmentActivity : exigée par local_auth pour la fenêtre d'empreinte.
class MainActivity : FlutterFragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Canal des notifications envoyées par le serveur (android.notification.channelId = "ntemo").
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val canal = NotificationChannel("ntemo", "Tontines et rappels", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Invitations, demandes, démarrage des tontines et rappels de cotisation."
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(canal)
        }
    }
}
