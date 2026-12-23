package home.family.vpn;

import java.net.URI;
import java.util.HashMap;
import java.util.Map;

/** A personal vless:// link from the home control panel, checked before use. */
final class Link {
    private static final String NAME = "[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?";
    final String id, host, sni, publicKey, shortId;
    final int port;

    private Link(String id, String host, int port, String sni, String publicKey, String shortId) {
        this.id = id;
        this.host = host;
        this.port = port;
        this.sni = sni;
        this.publicKey = publicKey;
        this.shortId = shortId;
    }

    /** Throws IllegalArgumentException if the text is not a link made by the home server. */
    static Link parse(String text) {
        if (text == null) throw new IllegalArgumentException("empty");
        URI uri = URI.create(text.trim());
        if (!"vless".equalsIgnoreCase(uri.getScheme()) || uri.getRawQuery() == null) throw new IllegalArgumentException("not a VPN link");
        Map<String, String> q = new HashMap<>();
        for (String pair : uri.getRawQuery().split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) q.put(pair.substring(0, eq), pair.substring(eq + 1));
        }
        if (!"reality".equals(q.get("security")) || !"tcp".equals(q.get("type")) || !"xtls-rprx-vision".equals(q.get("flow")))
            throw new IllegalArgumentException("unsupported link");
        int port = uri.getPort();
        if (port < 1 || port > 65535) throw new IllegalArgumentException("bad port");
        // Strict patterns also mean these values can be placed in the config without escaping.
        return new Link(
                check(uri.getRawUserInfo(), "[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"),
                check(uri.getHost(), NAME), port,
                check(q.get("sni"), NAME),
                check(q.get("pbk"), "[A-Za-z0-9_-]{43}"),
                check(q.get("sid"), "([0-9a-fA-F]{2}){0,8}"));
    }

    private static String check(String value, String pattern) {
        if (value == null || !value.matches(pattern)) throw new IllegalArgumentException("damaged link");
        return value;
    }

    /** Used once, to register this phone. It carries no phone traffic. */
    String registrationConfig() {
        return config(id, "");
    }

    /** Used for the VPN itself, with the id that belongs to this phone only. */
    String tunnelConfig(String deviceId) {
        return config(deviceId, "{\"tag\":\"phone\",\"port\":0,\"protocol\":\"tun\",\"settings\":{\"name\":\"tun0\",\"mtu\":" + TunnelService.MTU + "}}");
    }

    private String config(String id, String inbound) {
        return "{\"log\":{\"loglevel\":\"none\",\"access\":\"none\"},"
                + "\"inbounds\":[" + inbound + "],"
                + "\"outbounds\":[{\"tag\":\"home\",\"protocol\":\"vless\",\"settings\":{\"address\":\"" + host + "\",\"port\":" + port
                + ",\"id\":\"" + id + "\",\"encryption\":\"none\",\"flow\":\"xtls-rprx-vision\"},"
                + "\"streamSettings\":{\"network\":\"raw\",\"security\":\"reality\",\"realitySettings\":{\"serverName\":\"" + sni
                + "\",\"fingerprint\":\"chrome\",\"publicKey\":\"" + publicKey + "\",\"shortId\":\"" + shortId + "\"}}}]}";
    }
}
