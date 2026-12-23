package home.family.vpn;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.json.JSONObject;

import home.family.vpn.engine.Engine;

public class TunnelService extends VpnService {
    static final int MTU = 1500;
    static final String STOP = "home.family.vpn.STOP";

    enum State { OFF, CONNECTING, ON, UNREACHABLE, FAILED, USED }

    /** Read and changed on the main thread only. */
    static State state = State.OFF;
    static boolean running;
    static Runnable listener;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    // One thread for the whole app, so starting and stopping can never overlap.
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final ExecutorService CHECKS = Executors.newSingleThreadExecutor();
    private static ParcelFileDescriptor tun; // used on WORK only
    private static volatile int session;

    static String savedLink(Context c) {
        SharedPreferences p = c.getSharedPreferences("app", MODE_PRIVATE);
        String builtIn = builtInLink(c);
        // A newly installed copy with a new link inside replaces the old link.
        if (builtIn != null && !builtIn.equals(p.getString("builtIn", null))) {
            p.edit().putString("builtIn", builtIn).apply();
            saveLink(c, builtIn);
        }
        return p.getString("link", null);
    }

    /** A copy made for one person carries their link in assets/link.txt. It is added when signing, never in the repository. */
    private static String builtInLink(Context c) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getAssets().open("link.txt"), StandardCharsets.UTF_8))) {
            String link = r.readLine();
            Link.parse(link);
            return link;
        } catch (IOException | IllegalArgumentException e) {
            return null;
        }
    }

    static void saveLink(Context c, String link) {
        c.getSharedPreferences("app", MODE_PRIVATE).edit()
                .putString("link", link).putString("device", UUID.randomUUID().toString()).putBoolean("registered", false).apply();
    }

    /** Locks the link to this phone on first use. Returns false if another phone already has it. */
    private boolean register(Link link) throws Exception {
        SharedPreferences p = getSharedPreferences("app", MODE_PRIVATE);
        if (p.getBoolean("registered", false)) return true;
        String body = new JSONObject().put("invite", link.id).put("device", p.getString("device", null))
                .put("name", Build.MANUFACTURER + " " + Build.MODEL).toString();
        for (int attempt = 1; ; attempt++) {
            try {
                long answer = Engine.register(link.registrationConfig(), body);
                if (answer == 409) return false;
                if (answer != 200) throw new IOException("answer " + answer);
                break;
            } catch (Exception e) {
                if (attempt == 3) throw new IOException(e);
            }
        }
        p.edit().putBoolean("registered", true).commit();
        Thread.sleep(3000); // the home server restarts to let this phone in
        return true;
    }

    private static void set(State s) {
        state = s;
        if (listener != null) listener.run();
    }

    private static void post(int from, State s) {
        MAIN.post(() -> { if (from == session) set(s); });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && STOP.equals(intent.getAction())) {
            disconnect(State.OFF);
            return START_NOT_STICKY;
        }
        showNotification();
        int mine = ++session;
        running = true;
        set(State.CONNECTING);
        WORK.execute(() -> {
            closeTunnel();
            try {
                Link link = Link.parse(savedLink(this));
                try {
                    if (!register(link)) {
                        MAIN.post(() -> { if (mine == session) disconnect(State.USED); });
                        return;
                    }
                } catch (IOException e) {
                    MAIN.post(() -> { if (mine == session) disconnect(State.UNREACHABLE); });
                    return;
                }
                if (mine != session) return;
                tun = new Builder()
                        .setSession(getString(R.string.app_name))
                        .setMtu(MTU)
                        .addAddress("10.77.0.2", 30).addRoute("0.0.0.0", 0)
                        .addAddress("fd77:7777::2", 126).addRoute("::", 0) // keeps IPv6 from going around the VPN
                        .addDnsServer("1.1.1.1").addDnsServer("8.8.8.8")
                        .addDisallowedApplication(getPackageName()) // the app's own connection home must not loop
                        .establish();
                if (tun == null) throw new IllegalStateException("VPN permission is missing");
                Engine.start(link.tunnelConfig(getSharedPreferences("app", MODE_PRIVATE).getString("device", null)), tun.getFd());
                CHECKS.execute(() -> check(mine));
            } catch (Exception e) {
                closeTunnel();
                MAIN.post(() -> { if (mine == session) disconnect(State.FAILED); });
            }
        });
        return START_STICKY;
    }

    private void check(int mine) {
        for (int attempt = 0; attempt < 3 && mine == session; attempt++) {
            try {
                Engine.check();
                post(mine, State.ON);
                return;
            } catch (Exception e) {
                // Try again; the phone may still be switching networks.
            }
        }
        post(mine, State.UNREACHABLE);
    }

    private void disconnect(State end) {
        session++;
        running = false;
        WORK.execute(TunnelService::closeTunnel);
        set(end);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private static void closeTunnel() {
        Engine.stop();
        if (tun != null) {
            try { tun.close(); } catch (IOException ignored) { }
            tun = null;
        }
    }

    @Override
    public void onRevoke() {
        MAIN.post(() -> disconnect(State.OFF)); // another VPN took over, or the user turned it off in Settings
    }

    @Override
    public void onDestroy() {
        if (running) {
            session++;
            running = false;
            WORK.execute(TunnelService::closeTunnel);
            set(State.OFF);
        }
        super.onDestroy();
    }

    private void showNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("vpn", getString(R.string.app_name), NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(this, "vpn");
        } else {
            b = new Notification.Builder(this);
        }
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, TunnelService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        Notification n = b.setSmallIcon(R.drawable.ic_status)
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString(R.string.notification))
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, getString(R.string.disconnect), stop).build())
                .build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED);
        else startForeground(1, n);
    }
}
