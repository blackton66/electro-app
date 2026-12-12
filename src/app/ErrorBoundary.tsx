import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State { error: Error | null; info: string; }

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, info: '' };
  static getDerivedStateFromError(error: Error): State { return { error, info: '' }; }
  componentDidCatch(error: Error, info: ErrorInfo) { this.setState({ error, info: info.componentStack ?? '' }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'monospace', fontSize: 13, color: '#7a1f1f', background: '#fdeeec', height: '100%', overflow: 'auto' }}>
        <h2 style={{ marginTop: 0 }}>Ошибка в интерфейсе (приложение не умерло, данные целы)</h2>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{String(this.state.error.message)}</pre>
        <pre style={{ whiteSpace: 'pre-wrap', color: '#555' }}>{this.state.info}</pre>
        <button onClick={() => location.reload()}>Перезагрузить страницу</button>{' '}
        <button onClick={() => this.setState({ error: null, info: '' })}>Попробовать продолжить</button>
        <p>Пришлите скриншот этого окна разработчику — по тексту ошибки правится один конкретный файл.</p>
      </div>
    );
  }
}