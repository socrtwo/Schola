import type { ID, Offering, Presenter } from '../../../core/model';
import { pictureDraft, type PictureDraft } from '../../../ui';

type Place = { attachmentId: ID | null; url: string };

export const pictureOfOffering = (o: Offering | null): PictureDraft => pictureDraft({ attachmentId: o?.imageAttachmentId ?? undefined, url: o?.imageUrl });
export const photoOfPresenter = (p: Presenter | null): PictureDraft => pictureDraft({ attachmentId: p?.photoAttachmentId ?? undefined, url: p?.photoUrl });

/** The fields of the record that say where the picture is. The file is named only when there is one, or was one. */
export const pictureFields = (at: Place, before: Offering | null): Partial<Pick<Offering, 'imageUrl' | 'imageAttachmentId'>> =>
  ({ imageUrl: at.url, ...(at.attachmentId || before?.imageAttachmentId ? { imageAttachmentId: at.attachmentId } : {}) });
export const photoFields = (at: Place, before: Presenter | null): Partial<Pick<Presenter, 'photoUrl' | 'photoAttachmentId'>> =>
  ({ photoUrl: at.url, ...(at.attachmentId || before?.photoAttachmentId ? { photoAttachmentId: at.attachmentId } : {}) });
