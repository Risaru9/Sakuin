package com.sakuin.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.Test;

/**
 * Home-screen widgets are drawn by the launcher, which only accepts a short list of views.
 * APK 2.1.0 shipped font resources in the widget and showed "Tidak dapat memuat widget" on a
 * Xiaomi phone; this keeps every widget layout inside what all launchers can load.
 */
public class WidgetLayoutSafetyTest {
    private static final Path RES = Paths.get("src", "main", "res");
    private static final Path PROVIDER = Paths.get("src", "main", "java", "com", "sakuin", "app", "SakuinFinanceWidgetProvider.java");

    // RemoteViews classes available since API 22 (minSdk). Newer ones (CheckBox, Switch...) need API 31.
    private static final Set<String> ALLOWED_VIEWS = new HashSet<>(Arrays.asList(
            "FrameLayout", "LinearLayout", "RelativeLayout", "GridLayout", "AnalogClock", "Button",
            "Chronometer", "ImageButton", "ImageView", "ProgressBar", "TextView", "ViewFlipper",
            "ListView", "GridView", "StackView", "AdapterViewFlipper", "ViewStub"));

    private static String read(Path path) throws IOException {
        return new String(Files.readAllBytes(path), StandardCharsets.UTF_8);
    }

    private static Set<String> widgetLayouts() throws IOException {
        Set<String> layouts = new LinkedHashSet<>();
        for (String info : new String[] {"sakuin_finance_widget_info.xml"}) {
            Matcher matcher = Pattern.compile("android:(?:initialLayout|previewLayout)=\"@layout/(\\w+)\"")
                    .matcher(read(RES.resolve("xml").resolve(info)));
            while (matcher.find()) {
                layouts.add(matcher.group(1));
            }
        }
        assertFalse("No widget layouts found", layouts.isEmpty());
        layouts.add("sakuin_widget_rendered");
        return layouts;
    }

    /** A widget layout without its XML declaration and comments, which are not markup the launcher reads. */
    private static String readLayout(String layout) throws IOException {
        return read(RES.resolve("layout").resolve(layout + ".xml"))
                .replaceAll("<\\?xml[^>]*\\?>", "")
                .replaceAll("(?s)<!--.*?-->", "");
    }

    @Test
    public void widgetLayoutsUseOnlyLauncherSafeViews() throws IOException {
        for (String layout : widgetLayouts()) {
            String xml = readLayout(layout);
            Matcher tags = Pattern.compile("<([A-Za-z][\\w.]*)").matcher(xml);
            while (tags.find()) {
                assertTrue(layout + " uses <" + tags.group(1) + ">, which widgets cannot show",
                        ALLOWED_VIEWS.contains(tags.group(1)));
            }
        }
    }

    @Test
    public void widgetLayoutsAvoidFontsAndAppThemeAttributes() throws IOException {
        for (String layout : widgetLayouts()) {
            String xml = readLayout(layout);
            assertFalse(layout + " uses a font resource; widgets must use system fonts", xml.contains("@font/"));
            assertFalse(layout + " uses an app theme attribute the launcher cannot resolve",
                    xml.replace("?android:attr/", "").contains("?"));
        }
    }

    @Test
    public void everyViewTheProviderUpdatesExistsInAWidgetLayout() throws IOException {
        StringBuilder layouts = new StringBuilder();
        for (String layout : widgetLayouts()) {
            layouts.append(read(RES.resolve("layout").resolve(layout + ".xml")));
        }
        Matcher ids = Pattern.compile("R\\.id\\.(\\w+)").matcher(read(PROVIDER));
        while (ids.find()) {
            assertTrue("Widget layouts have no @+id/" + ids.group(1),
                    layouts.indexOf("@+id/" + ids.group(1) + "\"") >= 0);
        }
    }

    @Test
    public void widgetProviderInfoEnforcesTwoRowMinimumOnTallScreens() throws IOException {
        String xml = read(RES.resolve("xml").resolve("sakuin_finance_widget_info.xml"));
        assertTrue("minHeight should be >= 140dp for 20:9 5-row launchers", xml.contains("android:minHeight=\"140dp\""));
        assertTrue("minResizeWidth must be declared", xml.contains("android:minResizeWidth="));
        assertTrue("minResizeHeight must be declared", xml.contains("android:minResizeHeight="));
    }

    @Test
    public void normalizeSizeRecoversFromOemPixelWidthAndUltraThinStripMetrics() {
        // ColorOS/RealmeUI bug: width reported in px (960) while height is in dp (130) at 3x density.
        float[] pxFixed = SakuinFinanceWidgetProvider.normalizeSize(960f, 130f, 360f, 800f, 3f, false);
        assertEquals(320f, pxFixed[0], 0.5f);
        assertEquals(130f, pxFixed[1], 0.5f);

        // Broken ultra-thin aspect ratio (~7.6:1) should recover to a readable 4x2 proportion.
        float[] stripFixed = SakuinFinanceWidgetProvider.normalizeSize(320f, 42f, 360f, 800f, 3f, false);
        assertEquals(320f, stripFixed[0], 0.5f);
        assertTrue("Recovered height should be >= 130dp", stripFixed[1] >= 130f);

        // Legitimate 4x1 cell stays compact so the dedicated 1-row layout draws cleanly.
        float[] compactCell = SakuinFinanceWidgetProvider.normalizeSize(300f, 76f, 360f, 800f, 3f, false);
        assertEquals(300f, compactCell[0], 0.5f);
        assertEquals(76f, compactCell[1], 0.5f);
        assertTrue(SakuWidgetDrawing.isCompact(compactCell[0], compactCell[1], false));

        // Normal 4x2 phone widget stays untouched and uses the standard 4x2 card layout.
        float[] normal = SakuinFinanceWidgetProvider.normalizeSize(320f, 148f, 392f, 850f, 2.75f, false);
        assertEquals(320f, normal[0], 0.5f);
        assertEquals(148f, normal[1], 0.5f);
        assertFalse(SakuWidgetDrawing.isCompact(normal[0], normal[1], false));
    }
}
