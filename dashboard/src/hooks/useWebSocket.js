import { useEffect, useRef, useCallback } from "react";
import useProjectStore from "../store/projectStore";

export default function useWebSocket(projectId) {
  const socket = useRef(null);
  useEffect(() => {
    if (!projectId) return;
    const { setWsConnected, processEvent } = useProjectStore.getState();
    const url = new URL("/ws", window.location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("projectId", projectId);
    let timer;
    let retry = 0;
    function connect() {
      const ws = new WebSocket(url);
      socket.current = ws;
      ws.onopen = () => {
        if (socket.current !== ws) return;
        retry = 0;
        setWsConnected(true);
      };
      ws.onmessage = ({ data }) => {
        if (socket.current === ws) processEvent(JSON.parse(data));
      };
      ws.onclose = () => {
        if (socket.current !== ws) return;
        setWsConnected(false);
        timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000));
      };
    }
    connect();
    return () => {
      clearTimeout(timer);
      const ws = socket.current;
      socket.current = null;
      ws?.close();
      setWsConnected(false);
    };
  }, [projectId]);

  const sendMessage = useCallback(message => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(message));
    return true;
  }, []);
  return { sendMessage };
}
