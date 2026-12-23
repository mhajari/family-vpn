package home.family.vpn;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.VpnService;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private TextView status, hint;
    private Button main, paste;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setContentView(R.layout.main);
        status = findViewById(R.id.status);
        hint = findViewById(R.id.hint);
        main = findViewById(R.id.main);
        paste = findViewById(R.id.paste);
        findViewById(R.id.root).setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        main.setOnClickListener(v -> {
            if (TunnelService.savedLink(this) == null) pasteLink();
            else if (TunnelService.running) startService(new Intent(this, TunnelService.class).setAction(TunnelService.STOP));
            else connect();
        });
        paste.setOnClickListener(v -> pasteLink());
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
    }

    @Override
    protected void onStart() {
        super.onStart();
        TunnelService.listener = this::draw;
        draw();
    }

    @Override
    protected void onStop() {
        TunnelService.listener = null;
        super.onStop();
    }

    private void pasteLink() {
        ClipData clip = getSystemService(ClipboardManager.class).getPrimaryClip();
        CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).coerceToText(this);
        try {
            String link = text == null ? null : text.toString().trim();
            Link.parse(link);
            TunnelService.saveLink(this, link);
            Toast.makeText(this, R.string.link_saved, Toast.LENGTH_SHORT).show();
        } catch (IllegalArgumentException e) {
            Toast.makeText(this, R.string.link_bad, Toast.LENGTH_LONG).show();
        }
        draw();
    }

    private void connect() {
        Intent ask = VpnService.prepare(this);
        if (ask != null) startActivityForResult(ask, 1);
        else start();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == 1 && result == RESULT_OK) start();
    }

    private void start() {
        Intent i = new Intent(this, TunnelService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
        else startService(i);
    }

    private void draw() {
        boolean hasLink = TunnelService.savedLink(this) != null;
        int text, help;
        if (!hasLink) { text = R.string.no_link; help = R.string.no_link_hint; }
        else switch (TunnelService.state) {
            case CONNECTING: text = R.string.connecting; help = R.string.empty; break;
            case ON: text = R.string.connected; help = R.string.connected_hint; break;
            case UNREACHABLE: text = R.string.unreachable; help = TunnelService.running ? R.string.unreachable_hint : R.string.unreachable_off_hint; break;
            case USED: text = R.string.used; help = R.string.used_hint; break;
            case FAILED: text = R.string.failed; help = R.string.failed_hint; break;
            default: text = R.string.off; help = R.string.off_hint;
        }
        status.setText(text);
        hint.setText(help);
        main.setText(!hasLink ? R.string.paste : TunnelService.running ? R.string.disconnect : R.string.connect);
        main.setActivated(TunnelService.running);
        paste.setVisibility(hasLink && !TunnelService.running ? View.VISIBLE : View.INVISIBLE);
    }
}
