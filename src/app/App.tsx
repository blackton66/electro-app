import { useEffect } from 'react';
import { useAppStore } from '../state/store';
import ProjectsList from '../screens/ProjectsList';
import Editor from '../screens/Editor';

export default function App() {
  const current = useAppStore((s) => s.current);
  const loadList = useAppStore((s) => s.loadList);
  useEffect(() => { void loadList(); }, [loadList]);
  return current ? <Editor /> : <ProjectsList />;
}