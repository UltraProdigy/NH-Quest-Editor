package dev.gtnhplanner.calcoracle.nei;

import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.List;

import org.lwjgl.BufferUtils;
import org.lwjgl.opengl.GL11;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.util.ResourceLocation;

/**
 * A font renderer that records the strings drawn with it instead of drawing them. It stands in for
 * Minecraft's font renderer while a recipe handler draws its text, so the exporter can read the
 * lines NEI would show. Widths and wrapping are delegated to the real renderer.
 */
public final class RecordingFontRenderer extends FontRenderer {

    public static final class Line {

        public final String text;
        public final int x;
        public final int y;
        public final int color;
        public final boolean shadow;
        /** Where a line drawn under a scaled matrix lands, and the scale; k is 1 otherwise. */
        public final float fx, fy, k;

        Line(String text, int x, int y, int color, boolean shadow, float fx, float fy, float k) {
            this.text = text;
            this.x = x;
            this.y = y;
            this.color = color;
            this.shadow = shadow;
            this.fx = fx;
            this.fy = fy;
            this.k = k;
        }
    }

    /** The canvas's untransformed origin while one draws; NaN outside. */
    static float originX = Float.NaN, originY = Float.NaN;
    private static final FloatBuffer MATRIX = BufferUtils.createFloatBuffer(16);

    private final FontRenderer real;
    public final List<Line> lines = new ArrayList<Line>();

    public RecordingFontRenderer(Minecraft mc, FontRenderer real) {
        super(mc.gameSettings, new ResourceLocation("textures/font/ascii.png"), mc.renderEngine, real.getUnicodeFlag());
        this.real = real;
    }

    @Override
    public int drawString(String text, int x, int y, int color) {
        return record(text, x, y, color, false);
    }

    @Override
    public int drawString(String text, int x, int y, int color, boolean shadow) {
        return record(text, x, y, color, shadow);
    }

    @Override
    public int drawStringWithShadow(String text, int x, int y, int color) {
        return record(text, x, y, color, true);
    }

    /** FontRenderer.drawSplitString: the wrapped lines, FONT_HEIGHT apart. */
    @Override
    public void drawSplitString(String text, int x, int y, int width, int color) {
        if (text == null) {
            return;
        }
        for (Object line : real.listFormattedStringToWidth(text, width)) {
            record(String.valueOf(line), x, y, color, false);
            y += FONT_HEIGHT;
        }
    }

    private int record(String text, int x, int y, int color, boolean shadow) {
        if (text != null) {
            float k = 1, fx = x, fy = y;
            if (!Float.isNaN(originX)) {
                MATRIX.clear();
                GL11.glGetFloat(GL11.GL_MODELVIEW_MATRIX, MATRIX);
                float m = MATRIX.get(0);
                if (m > 0 && Math.abs(m - 1) > 1e-3f && Math.abs(MATRIX.get(5) - m) < 1e-3f) {
                    k = m;
                    fx = MATRIX.get(12) - originX + m * x;
                    fy = MATRIX.get(13) - originY + m * y;
                }
            }
            lines.add(new Line(text, x, y, color, shadow, fx, fy, k));
        }
        return x + getStringWidth(text) + (shadow ? 1 : 0);
    }

    @Override
    public int getStringWidth(String text) {
        return real.getStringWidth(text);
    }

    @Override
    public int getCharWidth(char c) {
        return real.getCharWidth(c);
    }

    @Override
    public String trimStringToWidth(String text, int width) {
        return real.trimStringToWidth(text, width);
    }

    @Override
    public String trimStringToWidth(String text, int width, boolean reverse) {
        return real.trimStringToWidth(text, width, reverse);
    }

    @Override
    @SuppressWarnings("rawtypes")
    public List listFormattedStringToWidth(String text, int width) {
        return real.listFormattedStringToWidth(text, width);
    }
}
