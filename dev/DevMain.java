import com.palco.karaoke.PalcoServer;

import java.io.*;
import java.util.*;

/** Roda o servidor do Palco no computador, para testar a interface no navegador. */
public class DevMain {
    public static void main(String[] args) throws Exception {
        final File assets = new File(args[0]);
        final File media = new File(args[1]);
        final File data = new File(args[2]);
        PalcoServer s = new PalcoServer(new PalcoServer.Host() {
            public InputStream openAsset(String path) throws IOException { return new FileInputStream(new File(assets, path)); }
            public File dataDir() { return data; }
            public File uploadDir() { File u = new File(media, "Palco"); u.mkdirs(); return u; }
            public List<File> removableRoots() { return Collections.singletonList(media); }
            public List<File> browseRoots() { return Collections.singletonList(media.getParentFile()); }
            public void log(String m) { System.out.println("[palco] " + m); }
        });
        int port = s.start(args.length > 3 ? Integer.parseInt(args[3]) : 8320);
        System.out.println("PORT " + port);
        Thread.currentThread().join();
    }
}
