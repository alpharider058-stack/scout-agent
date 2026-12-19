import { useEffect, useRef, useState } from 'react';
import { getWebSocketUrl } from '../api';
import type { AgentEvent, AgentStatus, BrowserFrame } from '../types';

export interface SocketState {
  connected: boolean;
  status: AgentStatus;
  currentUrl: string;
  currentTask: string;
  currentStep: number;
  events: AgentEvent[];
  frame: BrowserFrame | null;
}

export function useAgentSocket() {
  const [state, setState] = useState<SocketState>({
    connected: false,
    status: 'idle',
    currentUrl: '',
    currentTask: '',
    currentStep: 0,
    events: [],
    frame: null,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const pingTimer = useRef<number | null>(null);
  const unmounted = useRef(false);

  useEffect(() => {
    unmounted.current = false;

    const connect = () => {
      if (unmounted.current) return;
      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted.current) return;
        setState((prev) => ({ ...prev, connected: true }));
        if (pingTimer.current) window.clearInterval(pingTimer.current);
        pingTimer.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send('ping');
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        if (unmounted.current) return;
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'pong') return;

          if (msg.type === 'snapshot') {
            setState({
              connected: true,
              status: msg.status ?? 'idle',
              currentUrl: msg.current_url ?? '',
              currentTask: msg.current_task ?? '',
              currentStep: msg.current_step ?? 0,
              events: Array.isArray(msg.events) ? msg.events : [],
              frame: msg.frame ?? null,
            });
            return;
          }

          if (msg.type === 'status') {
            setState((prev) => ({
              ...prev,
              status: msg.status ?? prev.status,
              currentUrl: msg.current_url ?? prev.currentUrl,
              currentTask: msg.current_task ?? prev.currentTask,
              currentStep: msg.current_step ?? prev.currentStep,
            }));
            return;
          }

          if (msg.type === 'event' && msg.event) {
            const event: AgentEvent = msg.event;
            setState((prev) => ({
              ...prev,
              currentUrl: event.url || prev.currentUrl,
              currentStep: event.step ?? prev.currentStep,
              events: [...prev.events.slice(-399), event],
            }));
            return;
          }

          if (msg.type === 'frame' && msg.frame) {
            const frame: BrowserFrame = msg.frame;
            setState((prev) => ({
              ...prev,
              currentUrl: frame.url || prev.currentUrl,
              currentStep: frame.step ?? prev.currentStep,
              frame,
            }));
            return;
          }

          if (msg.type === 'cleared') {
            setState((prev) => ({
              ...prev,
              status: msg.status ?? 'idle',
              currentUrl: '',
              currentTask: '',
              currentStep: 0,
              events: [],
              frame: null,
            }));
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (pingTimer.current) {
          window.clearInterval(pingTimer.current);
          pingTimer.current = null;
        }
        if (unmounted.current) return;
        setState((prev) => ({ ...prev, connected: false }));
        reconnectTimer.current = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      unmounted.current = true;
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      if (pingTimer.current) window.clearInterval(pingTimer.current);
      wsRef.current?.close();
    };
  }, []);

  return state;
}
