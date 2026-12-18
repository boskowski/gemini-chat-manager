import type { ChatRecord, ExportOptions } from '../types/chat';
import type { AssetResolutionMap } from './markdown';

export function formatChatToJson(
  chat: ChatRecord,
  options: ExportOptions,
  assets?: AssetResolutionMap,
): string {
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    chat: {
      id: chat.id,
      url: chat.url,
      title: chat.title,
      pinned: chat.pinned,
      gem: chat.gem ?? null,
      createdAt: chat.createdAt ? new Date(chat.createdAt).toISOString() : null,
      updatedAt: new Date(chat.updatedAt).toISOString(),
      turnCount: chat.turns.length,
      wordCount: chat.wordCount,
      turns: chat.turns.map((turn, index) => ({
        index: index + 1,
        id: turn.id,
        timestamp: turn.timestamp ? new Date(turn.timestamp).toISOString() : null,
        user: {
          text: turn.userText,
          attachments: turn.userAttachments.map((att) => ({
            ...att,
            localPath: assets?.byUrl.get(att.url) ?? undefined,
          })),
        },
        model: {
          text: turn.modelText,
          ...(options.includeThinking && turn.thinkingText
            ? { thinking: turn.thinkingText }
            : {}),
          images: turn.modelImages.map((img) => ({
            ...img,
            localPath: assets?.byUrl.get(img.url) ?? undefined,
          })),
          citations: turn.citations,
        },
      })),
    },
  };

  return JSON.stringify(payload, null, 2) + '\n';
}
