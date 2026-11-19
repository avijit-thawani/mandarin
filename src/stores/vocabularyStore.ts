// Vocabulary store with localStorage persistence + Supabase cloud sync
// Source of truth: Supabase vocabulary table. localStorage is a cache for instant boot.
//
// Known limitation: browser TTS mispronounces single-char polyphonic words
// (多音字) like 了/的/着. No workaround yet — see ttsService.ts for details.

import { useState, useEffect, useCallback, useMemo } from 'react';
import type { Concept, Modality, ProgressSnapshot } from '../types/vocabulary';
import { createInitialModality, computeConceptKnowledge, updateModalityScore, computeModalityAverages, countByKnowledge } from '../utils/knowledge';
import { fetchFromCloud, saveToCloud, type SyncResult } from '../lib/syncService';
import { supabase } from '../lib/supabase';
import type { LearningFocus } from '../types/settings';

const STORAGE_KEY = 'langseed_progress';
const LAST_SYNC_KEY = 'langseed_last_sync';
const PROGRESS_CACHE_KEY = 'langseed_progress_cache';
const PENDING_SYNC_KEY = 'langseed_pending_sync';
// User id whose progress the local cache holds. The cache keys above are shared by
// every account on the device, so without this a second account signing in inherited
// the first one's words and the next sync wrote them under the wrong user id. That is
// how one user's 333 progress rows were replaced by another's in Oct 2026.
const CACHE_OWNER_KEY = 'langseed_cache_owner';

function loadCacheOwner(): string | null {
  try {
    return localStorage.getItem(CACHE_OWNER_KEY);
  } catch {
    return null;
  }
}

function saveCacheOwner(userId: string): void {
  try {
    localStorage.setItem(CACHE_OWNER_KEY, userId);
  } catch (e) {
    console.error('Failed to save cache owner:', e);
  }
}

// Load progress from localStorage
function loadProgress(): { concepts: Concept[] } {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const data = JSON.parse(stored);
      return {
        concepts: data.concepts || [],
      };
    }
  } catch (e) {
    console.error('Failed to load progress:', e);
  }
  return { concepts: [] };
}

// Save progress to localStorage
function saveProgress(concepts: Concept[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      concepts,
      lastUpdated: new Date().toISOString(),
    }));
  } catch (e) {
    console.error('Failed to save progress:', e);
  }
}

// Load progress cache from localStorage
function loadProgressCache(): ProgressSnapshot[] {
  try {
    const stored = localStorage.getItem(PROGRESS_CACHE_KEY);
    if (stored) {
      const data = JSON.parse(stored);
      return data.snapshots || [];
    }
  } catch (e) {
    console.error('Failed to load progress cache:', e);
  }
  return [];
}

// Save progress snapshot to cache
function saveProgressSnapshot(snapshot: ProgressSnapshot): void {
  try {
    const existing = loadProgressCache();
    // Keep last 100 snapshots
    const updated = [...existing, snapshot].slice(-100);
    localStorage.setItem(PROGRESS_CACHE_KEY, JSON.stringify({
      snapshots: updated,
      lastUpdated: new Date().toISOString(),
    }));
  } catch (e) {
    console.error('Failed to save progress cache:', e);
  }
}

export interface VocabularyStore {
  // Data
  concepts: Concept[];
  
  // Computed
  addedWords: Set<string>;
  availableChapters: number[];
  studyingCount: number;  // Words not paused
  
  // Progress stats
  progressSnapshots: ProgressSnapshot[];
  
  // Sync state
  isSyncing: boolean;
  syncError: string | null;
  lastSyncTime: string | null;
  hasUnsyncedChanges: boolean;
  hasPendingSync: boolean;  // True if there are changes waiting to sync
  
  // Actions
  togglePaused: (conceptId: string) => void;
  setChapterPaused: (chapter: number, paused: boolean) => void;
  getConceptById: (id: string) => Concept | undefined;
  getConceptByWord: (word: string) => Concept | undefined;
  
  // Custom word management (for Chat tab)
  addCustomWord: (word: string, pinyin: string, meaning: string, partOfSpeech: string, category?: string) => Promise<void>;
  deleteCustomWord: (word: string) => Promise<void>;
  
  // Quiz actions
  updateModalityKnowledge: (
    conceptId: string,
    questionModality: Modality,
    answerModality: Modality,
    correct: boolean,
    learningFocus: LearningFocus
  ) => void;
  
  // Progress
  recordProgressSnapshot: (sessionAttempts: number, sessionCorrect: number) => void;
  getModalityAverages: () => Record<Modality, number>;
  getKnowledgeCounts: () => { above80: number; above50: number; below50: number };

  // Cloud sync actions
  syncToCloud: (userId: string) => Promise<SyncResult>;
  loadFromCloud: (userId: string) => Promise<void>;
  clearSyncError: () => void;
  resetProgress: () => void;
  markPendingSync: () => void;
  clearPendingSync: () => void;
}

export function useVocabularyStore(): VocabularyStore {
  const [concepts, setConcepts] = useState<Concept[]>([]);
  // Whose progress `concepts` holds. Kept in state next to `concepts` and always set in
  // the same batch, so any closure sees a matching pair and syncToCloud can refuse to
  // upload one account's words under another's id. null = unknown (pre-existing cache).
  const [conceptsOwner, setConceptsOwner] = useState<string | null>(loadCacheOwner);
  const [progressSnapshots, setProgressSnapshots] = useState<ProgressSnapshot[]>([]);
  const [initialized, setInitialized] = useState(false);
  
  // Sync state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_SYNC_KEY);
    } catch {
      return null;
    }
  });
  const [lastLocalChangeTime, setLastLocalChangeTime] = useState<string | null>(null);
  const [hasPendingSync, setHasPendingSync] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PENDING_SYNC_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Load cached data on mount (instant boot from localStorage)
  useEffect(() => {
    const { concepts: loadedConcepts } = loadProgress();
    setConcepts(loadedConcepts);
    setProgressSnapshots(loadProgressCache());
    setInitialized(true);
  }, []);

  // Save data on change
  useEffect(() => {
    if (initialized) {
      saveProgress(concepts);
      setLastLocalChangeTime(new Date().toISOString());
    }
  }, [concepts, initialized]);
  
  // Track if there are unsynced changes
  const hasUnsyncedChanges = useMemo(() => {
    if (!lastLocalChangeTime) return false;
    if (!lastSyncTime) return concepts.length > 0;
    return new Date(lastLocalChangeTime) > new Date(lastSyncTime);
  }, [lastLocalChangeTime, lastSyncTime, concepts.length]);

  // Computed values
  const addedWords = useMemo(() => 
    new Set(concepts.map(c => c.word)),
    [concepts]
  );
  
  const studyingCount = useMemo(() => 
    concepts.filter(c => !c.paused).length,
    [concepts]
  );

  // Compute available chapters from loaded concepts
  const availableChapters = useMemo(() => {
    return [...new Set(concepts.map(c => c.chapter))].sort((a, b) => a - b);
  }, [concepts]);

  // Mark that there are changes waiting to sync
  const markPendingSync = useCallback(() => {
    setHasPendingSync(true);
    try {
      localStorage.setItem(PENDING_SYNC_KEY, 'true');
    } catch (e) {
      console.error('Failed to mark pending sync:', e);
    }
  }, []);
  
  // Clear pending sync flag
  const clearPendingSync = useCallback(() => {
    setHasPendingSync(false);
    try {
      localStorage.removeItem(PENDING_SYNC_KEY);
    } catch (e) {
      console.error('Failed to clear pending sync:', e);
    }
  }, []);

  const togglePaused = useCallback((conceptId: string) => {
    setConcepts(prev => prev.map(c => {
      if (c.id !== conceptId) return c;
      return { ...c, paused: !c.paused };
    }));
    markPendingSync();
  }, [markPendingSync]);

  const setChapterPaused = useCallback((chapter: number, paused: boolean) => {
    setConcepts(prev => prev.map(c => {
      if (c.chapter !== chapter || c.paused === paused) return c;
      return { ...c, paused };
    }));
    markPendingSync();
  }, [markPendingSync]);

  const getConceptById = useCallback((id: string) => 
    concepts.find(c => c.id === id),
    [concepts]
  );

  const getConceptByWord = useCallback((word: string) => 
    concepts.find(c => c.word === word),
    [concepts]
  );

  // Add a custom word via Chat or a trivia suggestion (Supabase vocabulary + user_progress).
  //
  // The user_progress row is written here rather than left to the debounced sync. A
  // vocabulary row on its own is invisible: loadFromCloud selects *from* user_progress
  // and replaces the local cache wholesale, so if the sync hadn't fired before the next
  // app open, the word vanished from Quiz, Study and Vocab while still sitting in the
  // shared catalog with no surface able to reach it. That is how the 97 orphans of
  // Sep 18 2026 accumulated, and an accepted trivia recommendation took the same path.
  const addCustomWord = useCallback(async (
    word: string,
    pinyin: string,
    meaning: string,
    partOfSpeech: string,
    category: string = 'other'
  ) => {
    // Reuse an existing catalog row rather than inserting a duplicate word. Matched on
    // word + pinyin, never word alone: 地 is both de and dì, and they are distinct words.
    const { data: existingVocab } = await supabase
      .from('vocabulary')
      .select('id')
      .eq('word', word)
      .eq('pinyin', pinyin)
      .limit(1)
      .maybeSingle();

    let vocabularyId = existingVocab?.id as string | undefined;

    if (!vocabularyId) {
      const { data: vocabRow, error: vocabError } = await supabase
        .from('vocabulary')
        .insert({ word, pinyin, meaning, part_of_speech: partOfSpeech, chapter: 0, source: 'chat', category })
        .select('id')
        .single();

      if (vocabError) {
        console.error('[VocabStore] Failed to insert custom word:', vocabError.message);
        throw new Error(vocabError.message);
      }
      vocabularyId = vocabRow.id as string;
    }

    const newConcept: Concept = {
      id: vocabularyId,
      word,
      pinyin,
      part_of_speech: partOfSpeech as Concept['part_of_speech'],
      meaning,
      chapter: 0,
      source: 'chat',
      category: category as Concept['category'],
      modality: createInitialModality(0),
      knowledge: 50,
      paused: false,
    };

    // Enrol the word for this user straight away. Upsert, so re-adding a word that
    // already has progress leaves the earned knowledge alone instead of resetting it.
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { error: progressError } = await supabase
        .from('user_progress')
        .upsert(
          {
            user_id: user.id,
            vocabulary_id: vocabularyId,
            knowledge: newConcept.knowledge,
            modality: newConcept.modality,
            paused: false,
          },
          { onConflict: 'user_id,vocabulary_id', ignoreDuplicates: true },
        );

      // Not fatal: the word is live locally and the next sync upserts the same row.
      // Worth surfacing, because this is the step whose absence created the orphans.
      if (progressError) {
        console.error('[VocabStore] Failed to enrol custom word:', progressError.message);
      }
    }

    setConcepts(prev => [...prev, newConcept]);
    markPendingSync();
  }, [markPendingSync]);

  // Delete a custom word (only source: 'chat' words)
  const deleteCustomWord = useCallback(async (word: string) => {
    const concept = concepts.find(c => c.word === word && c.source === 'chat');
    if (!concept) {
      console.warn(`[VocabStore] Cannot delete "${word}" — not a custom word or not found`);
      return;
    }

    // Delete user_progress first (FK constraint), then vocabulary
    const { error: progressError } = await supabase
      .from('user_progress')
      .delete()
      .eq('vocabulary_id', concept.id);

    if (progressError) {
      console.error('[VocabStore] Failed to delete user_progress:', progressError.message);
    }

    const { error: vocabError } = await supabase
      .from('vocabulary')
      .delete()
      .eq('id', concept.id);

    if (vocabError) {
      console.error('[VocabStore] Failed to delete vocabulary:', vocabError.message);
      throw new Error(vocabError.message);
    }

    setConcepts(prev => prev.filter(c => c.id !== concept.id));
  }, [concepts]);

  // Update modality knowledge after quiz answer
  // Updates BOTH question and answer modalities with different rates
  const updateModalityKnowledge = useCallback((
    conceptId: string,
    questionModality: Modality,
    answerModality: Modality,
    correct: boolean,
    learningFocus: LearningFocus
  ) => {
    setConcepts(prev => {
      const updatedConcepts = prev.map(c => {
        if (c.id !== conceptId) return c;
        
        // Update both modalities with different rates
        // Answer modality = higher rates (active recall)
        // Question modality = lower rates (passive recognition)
        let updatedModality = { ...c.modality };
        
        // Always update answer modality (primary test - higher rates)
        updatedModality[answerModality] = updateModalityScore(
          c.modality[answerModality], 
          correct, 
          true  // isAnswerModality = true (higher rates)
        );
        
        // Also update question modality if different (secondary benefit - lower rates)
        if (questionModality !== answerModality) {
          updatedModality[questionModality] = updateModalityScore(
            c.modality[questionModality], 
            correct, 
            false  // isAnswerModality = false (lower rates)
          );
        }
        
        // Recompute overall knowledge
        const newKnowledge = computeConceptKnowledge(updatedModality, learningFocus);
        
        return {
          ...c,
          modality: updatedModality,
          knowledge: newKnowledge,
        };
      });
      
      // Immediately save to localStorage to ensure persistence before navigation
      saveProgress(updatedConcepts);
      
      return updatedConcepts;
    });
    
    // Mark that we have changes to sync to cloud
    markPendingSync();
  }, [markPendingSync]);

  // Record a progress snapshot
  const recordProgressSnapshot = useCallback((sessionAttempts: number, sessionCorrect: number) => {
    const snapshot: ProgressSnapshot = {
      timestamp: new Date().toISOString(),
      totalWords: concepts.filter(c => !c.paused).length,
      wordsAbove50: concepts.filter(c => !c.paused && c.knowledge > 50).length,
      wordsAbove80: concepts.filter(c => !c.paused && c.knowledge > 80).length,
      avgKnowledge: computeModalityAverages(concepts.filter(c => !c.paused)),
      sessionAttempts,
      sessionCorrect,
    };
    
    saveProgressSnapshot(snapshot);
    setProgressSnapshots(prev => [...prev, snapshot].slice(-100));
  }, [concepts]);

  // Get modality averages for active concepts
  const getModalityAverages = useCallback(() => {
    return computeModalityAverages(concepts.filter(c => !c.paused));
  }, [concepts]);

  // Get knowledge counts
  const getKnowledgeCounts = useCallback(() => {
    return countByKnowledge(concepts.filter(c => !c.paused));
  }, [concepts]);

  const resetProgress = useCallback(() => {
    setConcepts([]);
    setProgressSnapshots([]);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(PROGRESS_CACHE_KEY);
  }, []);

  // Cloud sync: Save to Supabase
  const syncToCloud = useCallback(async (userId: string): Promise<SyncResult> => {
    // Never upload words that were loaded for someone else (or for nobody we can name).
    // The pending flag is left set; loadFromCloud for this user clears it.
    if (conceptsOwner !== userId) {
      console.warn('[VocabStore] Sync skipped: local vocabulary is not confirmed as this account\'s');
      return { success: false, error: 'Local vocabulary belongs to a different account' };
    }

    setIsSyncing(true);
    setSyncError(null);
    
    try {
      // Note: syncService needs to be updated to handle new concept structure
      const result = await saveToCloud(userId, concepts, []);
      
      if (result.success) {
        const now = new Date().toISOString();
        setLastSyncTime(now);
        localStorage.setItem(LAST_SYNC_KEY, now);
        // Clear pending sync flag on successful sync
        clearPendingSync();
      } else {
        setSyncError(result.error || 'Sync failed');
      }
      
      return result;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Unknown error';
      setSyncError(errorMsg);
      return { success: false, error: errorMsg };
    } finally {
      setIsSyncing(false);
    }
  }, [concepts, conceptsOwner, clearPendingSync]);

  // Cloud sync: Load from Supabase (source of truth)
  const loadFromCloud = useCallback(async (userId: string): Promise<void> => {
    setIsSyncing(true);
    setSyncError(null);

    // The cache is another account's: drop it before fetching, so this user never sees
    // or uploads those words even if the fetch below fails. A cache with no recorded
    // owner is kept on screen (it is almost always this user's, from before ownership
    // was tracked) but stays un-syncable until a load for this user replaces it.
    const cachedOwner = loadCacheOwner();
    const cacheIsForeign = cachedOwner !== null && cachedOwner !== userId;
    if (cacheIsForeign) {
      setConcepts([]);
      setConceptsOwner(null);
      setProgressSnapshots([]);
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(PROGRESS_CACHE_KEY);
      localStorage.removeItem(CACHE_OWNER_KEY);
      clearPendingSync();
    }
    
    try {
      const { concepts: cloudConcepts, error } = await fetchFromCloud(userId);
      
      if (error) {
        setSyncError(error);
        return;
      }
      
      if (cloudConcepts.length > 0) {
        // Migrate old concepts to new structure if needed
        const migratedConcepts = cloudConcepts.map(c => {
          if (!c.modality) {
            return {
              ...c,
              modality: createInitialModality(c.chapter),
              knowledge: (c as unknown as { understanding?: number }).understanding ?? 50,
            };
          }
          return c;
        }) as Concept[];
        
        setConcepts(migratedConcepts);
        setConceptsOwner(userId);
        saveProgress(migratedConcepts);
        saveCacheOwner(userId);
        
        const now = new Date().toISOString();
        setLastSyncTime(now);
        localStorage.setItem(LAST_SYNC_KEY, now);
        clearPendingSync();
        
        console.log(`[VocabStore] Loaded ${migratedConcepts.length} concepts from cloud`);
      } else if (cachedOwner === userId) {
        console.log('[VocabStore] No cloud data found, keeping local data');
      } else {
        // Nothing in the cloud for this user, and the cache was never confirmed as
        // theirs: start empty rather than adopt words of unknown origin.
        setConcepts([]);
        setConceptsOwner(userId);
        saveProgress([]);
        saveCacheOwner(userId);
        clearPendingSync();
        console.log('[VocabStore] No cloud data found, starting with an empty vocabulary');
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to load from cloud');
    } finally {
      setIsSyncing(false);
    }
  }, [clearPendingSync]);

  const clearSyncError = useCallback(() => {
    setSyncError(null);
  }, []);

  return {
    concepts,
    addedWords,
    availableChapters,
    studyingCount,
    progressSnapshots,
    // Sync state
    isSyncing,
    syncError,
    lastSyncTime,
    hasUnsyncedChanges,
    hasPendingSync,
    // Actions
    togglePaused,
    setChapterPaused,
    getConceptById,
    getConceptByWord,
    // Custom word management
    addCustomWord,
    deleteCustomWord,
    // Quiz actions
    updateModalityKnowledge,
    // Progress
    recordProgressSnapshot,
    getModalityAverages,
    getKnowledgeCounts,
    // Cloud sync
    syncToCloud,
    loadFromCloud,
    clearSyncError,
    resetProgress,
    markPendingSync,
    clearPendingSync,
  };
}
