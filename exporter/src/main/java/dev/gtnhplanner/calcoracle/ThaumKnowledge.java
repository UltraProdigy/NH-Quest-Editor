package dev.gtnhplanner.calcoracle;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;

import net.minecraft.client.Minecraft;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.nbt.NBTTagCompound;
import net.minecraft.util.StatCollector;

import cpw.mods.fml.common.registry.GameRegistry;

/**
 * Makes the client's player know every Thaumcraft aspect: until then aspect items are named "Unknown Aspect",
 * drawn as a question mark and left out of NEI's aspect tabs. Reflection only, as Thaumcraft is not on the
 * compile classpath.
 */
final class ThaumKnowledge {

    /** The name AspectRecipeIndex asks for when there is no player. */
    private static final String NO_PLAYER = "   ";

    private ThaumKnowledge() {}

    /** Called on the client thread once there is a player. */
    static void learnAspects() {
        if (!GtnhCalcOracleMod.isModLoaded("Thaumcraft")) return;
        try {
            learn(Minecraft.getMinecraft().thePlayer.getCommandSenderName());
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.warn("Could not learn Thaumcraft's aspects.", t);
        }
    }

    /** Learns them again, as the world may have sent its own list since, and records any still unknown in stages.json. */
    static void learnAndCheck() {
        if (!GtnhCalcOracleMod.isModLoaded("Thaumcraft")) return;
        String stage = Stages.Stage.DATA.id;
        try {
            List<String> stages = Stages.current().run();
            if (!stages.isEmpty()) stage = stages.get(0);
            String player = Minecraft.getMinecraft().thePlayer.getCommandSenderName();
            learn(player);
            Collection<?> aspects = aspects();
            int known = 0;
            Method discovered = Class.forName("thaumcraft.api.ThaumcraftApiHelper")
                .getMethod("hasDiscoveredAspect", String.class, aspectClass());
            for (Object aspect : aspects) {
                if (Boolean.TRUE.equals(discovered.invoke(null, player, aspect))) known++;
            }
            List<String> unnamed = unknown(itemNames(aspects), unknownName());
            GtnhCalcOracleMod.LOG.info(
                "Thaumcraft aspects known to {}: {} of {}; aspect items still named unknown: {}.",
                player, Integer.valueOf(known), Integer.valueOf(aspects.size()), Integer.valueOf(unnamed.size()));
            if (known < aspects.size()) {
                StageManifest.partFailed(stage + "/aspects", (aspects.size() - known) + " of " + aspects.size() + " aspects are not known");
            }
            if (!unnamed.isEmpty()) {
                StageManifest.partFailed(stage + "/aspect-names", unnamed.size() + " aspect items are named unknown");
            }
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.warn("Could not learn Thaumcraft's aspects.", t);
            StageManifest.partFailed(stage + "/aspects", "the aspects could not be learned: " + t);
        }
    }

    private static void learn(String player) throws Exception {
        Method complete = Class.forName("thaumcraft.common.lib.research.ResearchManager")
            .getMethod("completeAspectUnsaved", String.class, aspectClass(), Short.TYPE);
        for (Object aspect : aspects()) {
            complete.invoke(null, player, aspect, Short.valueOf(Short.MAX_VALUE));
            complete.invoke(null, NO_PLAYER, aspect, Short.valueOf(Short.MAX_VALUE));
        }
        plainPrimalNames();
    }

    /** AspectRecipeIndex colours the primal aspects' names; the site shows names without colour codes. */
    private static void plainPrimalNames() {
        if (!GtnhCalcOracleMod.isModLoaded("aspectrecipeindex")) return;
        try {
            Field color = Class.forName("com.gtnewhorizons.aspectrecipeindex.util.ARIConfig").getField("colorPrimalAspectNames");
            color.setBoolean(null, false);
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.warn("Could not turn off the colours in aspect names: {}", String.valueOf(t));
        }
    }

    private static Class<?> aspectClass() throws ClassNotFoundException {
        return Class.forName("thaumcraft.api.aspects.Aspect");
    }

    private static Collection<?> aspects() throws Exception {
        return ((Map<?, ?>) aspectClass().getField("aspects").get(null)).values();
    }

    private static String unknownName() {
        return StatCollector.translateToLocal("tc.aspect.unknown");
    }

    private static List<String> itemNames(Collection<?> aspects) throws Exception {
        List<String> names = new ArrayList<String>();
        Item item = GameRegistry.findItem("aspectrecipeindex", "aspect");
        if (item == null) return names;
        Method tag = aspectClass().getMethod("getTag");
        for (Object aspect : aspects) {
            ItemStack stack = new ItemStack(item, 1, 0);
            NBTTagCompound nbt = new NBTTagCompound();
            nbt.setString("Aspect", String.valueOf(tag.invoke(aspect)));
            stack.setTagCompound(nbt);
            names.add(stack.getDisplayName());
        }
        return names;
    }

    /** The names that are the "unknown" one, colour codes aside. */
    static List<String> unknown(Collection<String> names, String unknownName) {
        List<String> out = new ArrayList<String>();
        for (String name : names) {
            if (name == null || name.replaceAll("\u00a7.", "").trim().equalsIgnoreCase(unknownName.trim())) out.add(name);
        }
        return out;
    }
}
