import { OPEN_WITH } from './openWith.ts';
import type { OpenWithState } from './openWith.ts';
import type { Probe } from './probe.ts';
import { t } from './strings.ts';

/** Drive offers the app for this type, and these few bytes are enough to be one. */
const PDF = '%PDF-1.4\ntrailer<</Root<<>>>>\n%%EOF\n';

const openWith: Probe = {
  id: OPEN_WITH,
  decision: '0011',
  title: () => t('openWithTitle'),
  about: () => t('openWithAbout'),
  needs: { person: true },
  async run({ app: { drive }, folder, keep }) {
    const parent = await folder();
    const [id = '', ...fileIds] = await drive.ids(3);
    const { webViewLink } = await drive.createFolder({ id, name: 'Open with', parents: [parent] });
    await Promise.all(
      fileIds.map((fileId, i) =>
        drive.createText(
          { id: fileId, name: `Open me ${i + 1}.pdf`, parents: [id], mimeType: 'application/pdf' },
          PDF,
        ),
      ),
    );
    await keep({ fileIds } satisfies OpenWithState);
    return {
      outcome: 'waiting',
      detail: t('openWithSteps'),
      data: { files: fileIds.length },
      ...(webViewLink !== undefined && { link: webViewLink }),
    };
  },
};

export default [openWith];
