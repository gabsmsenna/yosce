package br.com.easyosce.management;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Minimal, deterministic, zero-dependency PDF 1.4 writer using standard Type1 Helvetica
 * fonts with WinAnsiEncoding so Portuguese diacritics render cleanly and text remains searchable.
 */
final class SimplePdfWriter {
    private static final int PAGE_WIDTH = 595;
    private static final int PAGE_HEIGHT = 842;
    private static final int MARGIN_X = 48;
    private static final int TOP_Y = 790;
    private static final int BOTTOM_Y = 58;

    private final List<StringBuilder> pages = new ArrayList<>();
    private StringBuilder current;
    private int cursorY;

    SimplePdfWriter() {
        newPage();
    }

    void heading(String text) {
        ensureSpace(26);
        writeWrapped(text, "F2", 15, 20, 68);
        cursorY -= 4;
    }

    void subheading(String text) {
        ensureSpace(22);
        cursorY -= 6;
        writeWrapped(text, "F2", 11, 15, 86);
        cursorY -= 2;
    }

    void line(String text) {
        writeWrapped(text, "F1", 10, 14, 92);
    }

    void boldLine(String text) {
        writeWrapped(text, "F2", 10, 14, 90);
    }

    void mutedLine(String text) {
        writeWrapped(text, "F1", 8, 12, 110);
    }

    void divider() {
        ensureSpace(14);
        cursorY -= 4;
        current.append("0.82 w 0.78 0.78 0.80 RG ")
            .append(MARGIN_X).append(' ').append(cursorY).append(" m ")
            .append(PAGE_WIDTH - MARGIN_X).append(' ').append(cursorY).append(" l S 0 0 0 RG\n");
        cursorY -= 10;
    }

    void spacer(int points) {
        ensureSpace(points);
        cursorY -= points;
    }

    byte[] toBytes() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        List<Integer> offsets = new ArrayList<>();
        writeAscii(out, "%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n");

        // Object numbering:
        // 1 = Catalog, 2 = Pages, 3 = F1 (Helvetica), 4 = F2 (Helvetica-Bold)
        // For each page i: pageObj = 5 + i*2, contentObj = 6 + i*2
        int pageCount = pages.size();
        int totalObjects = 4 + pageCount * 2;

        // 1: Catalog
        offsets.add(out.size());
        writeAscii(out, "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        // 2: Pages
        offsets.add(out.size());
        StringBuilder kids = new StringBuilder();
        for (int i = 0; i < pageCount; i++) {
            if (i > 0) kids.append(' ');
            kids.append(5 + i * 2).append(" 0 R");
        }
        writeAscii(out, "2 0 obj\n<< /Type /Pages /Kids [ " + kids + " ] /Count " + pageCount + " >>\nendobj\n");

        // 3: Helvetica
        offsets.add(out.size());
        writeAscii(out, "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");

        // 4: Helvetica-Bold
        offsets.add(out.size());
        writeAscii(out, "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");

        for (int i = 0; i < pageCount; i++) {
            int pageObj = 5 + i * 2;
            int contentObj = 6 + i * 2;
            StringBuilder streamBuilder = new StringBuilder(pages.get(i));
            // Page footer
            String footer = "Pagina " + (i + 1) + " de " + pageCount;
            streamBuilder.append("BT /F1 8 Tf ")
                .append(PAGE_WIDTH - MARGIN_X - 65).append(" 34 Td (")
                .append(pdfEscape(footer)).append(") Tj ET\n");
            byte[] streamBytes = toWinAnsi(streamBuilder.toString());

            offsets.add(out.size());
            writeAscii(out, pageObj + " 0 obj\n"
                + "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PAGE_WIDTH + " " + PAGE_HEIGHT + "] "
                + "/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> "
                + "/Contents " + contentObj + " 0 R >>\nendobj\n");

            offsets.add(out.size());
            writeAscii(out, contentObj + " 0 obj\n<< /Length " + streamBytes.length + " >>\nstream\n");
            out.writeBytes(streamBytes);
            writeAscii(out, "\nendstream\nendobj\n");
        }

        int xrefPos = out.size();
        writeAscii(out, "xref\n0 " + (totalObjects + 1) + "\n");
        writeAscii(out, "0000000000 65535 f \n");
        for (int offset : offsets) {
            writeAscii(out, String.format("%010d 00000 n \n", offset));
        }
        writeAscii(out, "trailer\n<< /Size " + (totalObjects + 1) + " /Root 1 0 R >>\n"
            + "startxref\n" + xrefPos + "\n%%EOF\n");
        return out.toByteArray();
    }

    private void newPage() {
        current = new StringBuilder();
        pages.add(current);
        cursorY = TOP_Y;
    }

    private void ensureSpace(int needed) {
        if (cursorY - needed < BOTTOM_Y) {
            newPage();
        }
    }

    private void writeWrapped(String raw, String font, int fontSize, int leading, int maxChars) {
        if (raw == null) return;
        for (String paragraph : raw.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1)) {
            if (paragraph.isEmpty()) {
                ensureSpace(leading);
                cursorY -= leading;
                continue;
            }
            for (String line : wrap(paragraph, maxChars)) {
                ensureSpace(leading);
                current.append("BT /").append(font).append(' ').append(fontSize).append(" Tf ")
                    .append(MARGIN_X).append(' ').append(cursorY).append(" Td (")
                    .append(pdfEscape(line)).append(") Tj ET\n");
                cursorY -= leading;
            }
        }
    }

    private static List<String> wrap(String text, int maxChars) {
        List<String> result = new ArrayList<>();
        String[] words = text.split("\\s+");
        StringBuilder line = new StringBuilder();
        for (String word : words) {
            if (line.isEmpty()) {
                if (word.length() <= maxChars) {
                    line.append(word);
                } else {
                    for (int i = 0; i < word.length(); i += maxChars) {
                        String chunk = word.substring(i, Math.min(word.length(), i + maxChars));
                        if (i + maxChars < word.length()) result.add(chunk);
                        else line.append(chunk);
                    }
                }
            } else if (line.length() + 1 + word.length() <= maxChars) {
                line.append(' ').append(word);
            } else {
                result.add(line.toString());
                line = new StringBuilder(word);
            }
        }
        if (!line.isEmpty()) result.add(line.toString());
        return result;
    }

    private static String pdfEscape(String text) {
        StringBuilder sb = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch == '\\' || ch == '(' || ch == ')') {
                sb.append('\\').append(ch);
            } else if (ch == '\u2014' || ch == '\u2013') {
                sb.append('-');
            } else if (ch == '\u00B7') {
                sb.append('-');
            } else {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    private static byte[] toWinAnsi(String text) {
        return text.getBytes(StandardCharsets.ISO_8859_1);
    }

    private static void writeAscii(ByteArrayOutputStream out, String text) {
        out.writeBytes(text.getBytes(StandardCharsets.ISO_8859_1));
    }
}
