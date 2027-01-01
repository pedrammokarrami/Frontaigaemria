/** React glue between committed searches and the PostSearchAdSlot overlay. */
import { useCallback, useState } from 'react';
import { maybeShowPostSearchAd } from './postSearchAd';
import type { PostSearchAdSlotState } from './PostSearchAdSlot';

export function usePostSearchAd(videoUrl?: string): {
  adSlot: PostSearchAdSlotState | null;
  notifySearch: (query: string) => Promise<void>;
  closeAd: () => void;
} {
  const [adSlot, setAdSlot] = useState<PostSearchAdSlotState | null>(null);

  const notifySearch = useCallback(
    async (query: string) => {
      try {
        const decision = await maybeShowPostSearchAd({ query });
        if (decision) setAdSlot({ decision, videoUrl });
      } catch {
        // never let the ad flow disturb the search UX
      }
    },
    [videoUrl],
  );

  const closeAd = useCallback(() => setAdSlot(null), []);

  return { adSlot, notifySearch, closeAd };
}

export default usePostSearchAd;
