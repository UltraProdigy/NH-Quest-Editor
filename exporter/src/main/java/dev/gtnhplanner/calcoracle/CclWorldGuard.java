package dev.gtnhplanner.calcoracle;

import cpw.mods.fml.common.eventhandler.EventPriority;
import cpw.mods.fml.common.eventhandler.SubscribeEvent;
import net.minecraft.world.World;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.world.ChunkDataEvent;
import net.minecraftforge.event.world.ChunkEvent;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Map;

/**
 * CodeChickenLib adds an unseen world on chunk load but throws on chunk unload/save instead. In 2.8.4 the
 * overworld goes missing from its map during the export, so add it back first, as its chunk load handler would.
 */
public final class CclWorldGuard {

    private static Field worldMap;
    private static Method onWorldLoad;

    static void register() {
        try {
            Class<?> manager = Class.forName("codechicken.lib.world.WorldExtensionManager");
            worldMap = manager.getDeclaredField("worldMap");
            worldMap.setAccessible(true);
            onWorldLoad = manager.getDeclaredMethod("onWorldLoad", World.class);
            onWorldLoad.setAccessible(true);
        } catch (Throwable t) {
            return; // no CodeChickenLib, or a different one
        }
        MinecraftForge.EVENT_BUS.register(new CclWorldGuard());
    }

    @SubscribeEvent(priority = EventPriority.HIGHEST)
    public void onChunkUnload(ChunkEvent.Unload event) {
        ensure(event.world);
    }

    @SubscribeEvent(priority = EventPriority.HIGHEST)
    public void onChunkSave(ChunkDataEvent.Save event) {
        ensure(event.world);
    }

    private static void ensure(World world) {
        try {
            Map<?, ?> map = (Map<?, ?>) worldMap.get(null);
            if (world == null || map.get(world) != null) {
                return;
            }
            synchronized (CclWorldGuard.class) {
                if (map.get(world) == null) {
                    GtnhCalcOracleMod.LOG.warn("CodeChickenLib lost track of {}; adding it back.", world);
                    onWorldLoad.invoke(null, world);
                }
            }
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.warn("Could not check CodeChickenLib's world extensions.", t);
        }
    }
}
