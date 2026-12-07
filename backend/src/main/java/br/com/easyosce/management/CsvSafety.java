package br.com.easyosce.management;

import java.math.BigDecimal;
import java.math.RoundingMode;

final class CsvSafety {
    private CsvSafety() {}

    static String text(String value) {
        if (value == null) return "";
        String sanitized = needsFormulaGuard(value) ? "'" + value : value;
        if (sanitized.indexOf(',') >= 0 || sanitized.indexOf('"') >= 0
            || sanitized.indexOf('\n') >= 0 || sanitized.indexOf('\r') >= 0) {
            return "\"" + sanitized.replace("\"", "\"\"") + "\"";
        }
        return sanitized;
    }

    static String score(BigDecimal value) {
        if (value == null) return "";
        return value.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    private static boolean needsFormulaGuard(String value) {
        if (value.isEmpty()) return false;
        char first = value.charAt(0);
        if (isFormulaTrigger(first)) return true;
        int index = 0;
        while (index < value.length() && Character.isWhitespace(value.charAt(index))) {
            index++;
        }
        return index < value.length() && isFormulaTrigger(value.charAt(index));
    }

    private static boolean isFormulaTrigger(char ch) {
        return ch == '=' || ch == '+' || ch == '-' || ch == '@' || ch == '\t' || ch == '\r';
    }
}
