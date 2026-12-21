/** The command page owns the conversation; a mock session owns focused practice.
 * Route visibility never rewrites the user's saved assistant preference. */
export function allowsAssistantPanel(path: string): boolean {
  return path !== "/app" && path !== "/app/" && !/^\/app\/mock\/room\/?$/.test(path);
}
