/** The dev site, at its own address or its Worker's workers.dev one, and local builds. */
export const isDevHost = (hostname: string) => /^(dev\.|nh-quest-editor-dev\.|localhost$|127\.0\.0\.1$)/.test(hostname);
