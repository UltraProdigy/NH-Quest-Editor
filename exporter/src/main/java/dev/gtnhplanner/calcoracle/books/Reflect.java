package dev.gtnhplanner.calcoracle.books;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;

/** Reads the book mods by reflection, so the exporter builds without them. */
final class Reflect {

    private Reflect() {}

    static Object call(Object target, String name, Object... args) throws Exception {
        if (target == null) throw new NullPointerException("calling " + name + " on null");
        Method m = method(target.getClass(), name, args, false);
        if (m == null) throw new NoSuchMethodException(target.getClass().getName() + "." + name);
        return m.invoke(target, args);
    }

    static Object safeCall(Object target, String name) {
        try {
            return call(target, name);
        } catch (Throwable t) {
            return null;
        }
    }

    static Object callStatic(String className, String name, Object... args) throws Exception {
        Method m = method(Class.forName(className), name, args, true);
        if (m == null) throw new NoSuchMethodException(className + "." + name);
        return m.invoke(null, args);
    }

    static Object staticField(String className, String name) {
        try {
            Field f = Class.forName(className).getDeclaredField(name);
            f.setAccessible(true);
            return f.get(null);
        } catch (Throwable t) {
            return null;
        }
    }

    /** A field of the object, declared in its class or any parent; null when there is none. */
    static Object field(Object target, String name) {
        for (Class<?> c = target == null ? null : target.getClass(); c != null; c = c.getSuperclass()) {
            try {
                Field f = c.getDeclaredField(name);
                f.setAccessible(true);
                return f.get(target);
            } catch (NoSuchFieldException e) {
                // the parent may have it
            } catch (Throwable t) {
                return null;
            }
        }
        return null;
    }

    static Object either(Object o, String getter, String fieldName) {
        Object value = safeCall(o, getter);
        return value != null ? value : field(o, fieldName);
    }

    /** The first method by name and argument count whose parameters accept the arguments (public first, then declared). */
    private static Method method(Class<?> type, String name, Object[] args, boolean isStatic) {
        List<Method> candidates = new ArrayList<Method>();
        for (Method m : type.getMethods()) candidates.add(m);
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            for (Method m : c.getDeclaredMethods()) candidates.add(m);
        }
        for (Method m : candidates) {
            if (!m.getName().equals(name) || Modifier.isStatic(m.getModifiers()) != isStatic) continue;
            Class<?>[] params = m.getParameterTypes();
            if (params.length != args.length || !accepts(params, args)) continue;
            m.setAccessible(true);
            return m;
        }
        return null;
    }

    private static boolean accepts(Class<?>[] params, Object[] args) {
        for (int i = 0; i < params.length; i++) {
            Class<?> p = params[i];
            if (args[i] == null) {
                if (p.isPrimitive()) return false;
                continue;
            }
            if (p.isPrimitive()) {
                p = p == int.class ? Integer.class : p == float.class ? Float.class : p == boolean.class ? Boolean.class
                    : p == long.class ? Long.class : p == double.class ? Double.class : p;
            }
            if (!p.isInstance(args[i])) return false;
        }
        return true;
    }
}
