/** Shown when the server rejects a save because someone else saved a newer revision. */
import { useState } from 'react';
import { Button, Dialog } from '../components';
import { getEnv } from '../context';
import { t, useT } from '../i18n';
import { replaceProject, toast, useDocStore } from '../store';
import { saveNow } from '../persistence';
import { saveAsCmd } from './fileActions';
import type { Closeable } from './Simple';

export function ConflictDialog({ onClose }: Closeable) {
  useT();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const reload = () =>
    run(async () => {
      const env = getEnv();
      const id = useDocStore.getState().project?.id;
      if (!id) return;
      const loaded = await env.storage.loadProject(id);
      replaceProject(loaded.project, { revision: loaded.revision });
      toast(t('Loaded the latest version'), 'success');
    });
  return (
    <Dialog
      title={t('This project was changed elsewhere')}
      onClose={onClose}
      width={480}
      footer={
        <>
          <Button disabled={busy} onClick={() => void run(saveAsCmd)}>
            {t('Save as a copy')}
          </Button>
          <Button disabled={busy} variant="danger" onClick={() => void run(() => saveNow({ force: true }))}>
            {t('Overwrite')}
          </Button>
          <Button disabled={busy} variant="primary" onClick={() => void reload()}>
            {t('Load latest')}
          </Button>
        </>
      }
    >
      <p>{t('Someone saved a newer version of this project while you were editing. Your changes have not been saved yet.')}</p>
      <ul className="pe-hint-list">
        <li>{t('Load latest: discard your unsaved changes and open the newest version.')}</li>
        <li>{t('Save as a copy: keep your changes in a new project.')}</li>
        <li>{t('Overwrite: replace the newer version with yours.')}</li>
      </ul>
    </Dialog>
  );
}
