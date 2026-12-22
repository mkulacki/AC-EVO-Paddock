package io.github.mkulacki.paddockdash;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Finds Curb & Apex on the home network: broadcasts "PADDOCK_DASH_DISCOVER" over UDP to the dash's port, and Curb & Apex
 * (src/dash.js, startDiscovery) answers {"paddock":"dash","port":8090,"name":"<PC name>"}. Asks every few seconds
 * while running and reports what answered, on the main thread.
 */
final class Discovery {
    static final String MAGIC = "PADDOCK_DASH_DISCOVER 1";

    interface Listener { void onFound(List<Found> found); }

    static final class Found {
        final String address; // "192.168.1.20:8090"
        final String name;    // the PC's name
        Found(String address, String name) { this.address = address; this.name = name; }
    }

    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean running;
    private Thread thread;
    private volatile int[] ports = { MainActivity.DEFAULT_PORT };

    Discovery(Listener listener) { this.listener = listener; }

    boolean isRunning() { return running; }

    /** Starts asking (on the dash's default port and, when known, the port the last PC used). */
    void start(int... ports) {
        if (ports.length > 0) this.ports = ports;
        if (running) return;
        running = true;
        thread = new Thread(this::loop, "paddock-discovery");
        thread.setDaemon(true);
        thread.start();
    }

    void stop() {
        running = false;
        if (thread != null) thread.interrupt();
        thread = null;
    }

    private void loop() {
        while (running) {
            final List<Found> found = askOnce();
            if (!running) return;
            main.post(() -> { if (running) listener.onFound(found); });
            try { Thread.sleep(2500); } catch (InterruptedException e) { return; }
        }
    }

    private List<Found> askOnce() {
        Map<String, Found> found = new LinkedHashMap<>();
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            byte[] msg = MAGIC.getBytes(StandardCharsets.US_ASCII);
            for (InetAddress to : targets()) {
                for (int port : ports) {
                    try { s.send(new DatagramPacket(msg, msg.length, to, port)); } catch (Exception ignored) { /* that network refuses broadcasts */ }
                }
            }
            long end = System.currentTimeMillis() + 1500;
            byte[] buf = new byte[512];
            while (running) {
                long left = end - System.currentTimeMillis();
                if (left <= 0) break;
                s.setSoTimeout((int) left);
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                try { s.receive(p); } catch (SocketTimeoutException e) { break; }
                try {
                    JSONObject j = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                    int port = j.optInt("port", 0);
                    if (!"dash".equals(j.optString("paddock")) || port < 1 || port > 65535) continue;
                    String name = j.optString("name", "PC");
                    if (name.length() > 40) name = name.substring(0, 40);
                    String address = p.getAddress().getHostAddress() + ":" + port;
                    found.put(address, new Found(address, name));
                } catch (Exception ignored) { /* not an answer from Curb & Apex */ }
            }
        } catch (Exception ignored) { /* no network: nothing found this time */ }
        return new ArrayList<>(found.values());
    }

    /** 255.255.255.255 and the broadcast address of each network the tablet is on. */
    private static List<InetAddress> targets() {
        List<InetAddress> out = new ArrayList<>();
        try { out.add(InetAddress.getByName("255.255.255.255")); } catch (Exception ignored) { /* never */ }
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress a : ni.getInterfaceAddresses()) {
                    InetAddress b = a.getBroadcast();
                    if (b != null && !out.contains(b)) out.add(b);
                }
            }
        } catch (Exception ignored) { /* the general broadcast is still there */ }
        return out;
    }
}
