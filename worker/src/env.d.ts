/* Cloudflare Workers runtime globals for static type checking across worker/src. */
declare class WebSocketPair {
  0: WebSocket;
  1: WebSocket;
}

declare class HTMLRewriter {
  on(selector: string, handlers: Record<string, (el: any) => void | Promise<void>>): this;
  onDocument(handlers: Record<string, (doc: any) => void | Promise<void>>): this;
  transform(response: Response): Response;
}

declare interface WebSocket {
  accept(): void;
}
