"use client";
import { useState, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Undo2, Trophy, Calendar, FileText, RotateCcw, Plus, Minus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { auth, db, signInAnonymously, serverTimestamp } from '@/lib/firebase.js';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  writeBatch,
  deleteDoc,
  setDoc,
  updateDoc,
  increment,
  getDoc,
} from 'firebase/firestore';

interface SetResult {
  id: string;
  p1Games: number;
  p2Games: number;
  winner: 'p1' | 'p2';
  completedAt: Date;
  notes?: string;
}

interface CurrentGameState {
  p1Points: number;
  p2Points: number;
  isDeuce: boolean;
  advantage: 'p1' | 'p2' | null;
  isTiebreak: boolean;
  tiebreakP1: number;
  tiebreakP2: number;
  servingPlayer: 'p1' | 'p2';
}

interface CurrentSetState {
  p1Games: number;
  p2Games: number;
  currentGame: CurrentGameState;
  setComplete: boolean;
  winner: 'p1' | 'p2' | null;
  setId: string;
  startedAt: Date;
}

interface SessionState {
  currentSet: CurrentSetState;
  completedSets: SetResult[];
  sessionNotes: string;
  sessionId: string;
  isActive: boolean;
}

interface MatchItem {
  id: string;
  winnerId: 'p1' | 'p2';
  createdAt: Date | null;
  notes: string;
  adjustment?: boolean;
  finalScore: string;
  setResults: SetResult[];
}

interface PlayerStats {
  name: string;
  todayWins: number;
  totalWins: number;
  setsWon: number;
}

const TennisDuo = () => {
  const [players, setPlayers] = useState<PlayerStats[]>([
    { name: 'Dhwanish', todayWins: 0, totalWins: 0, setsWon: 0 },
    { name: 'Raj', todayWins: 0, totalWins: 0, setsWon: 0 }
  ]);
  
  const [sessionState, setSessionState] = useState<SessionState>({
    currentSet: {
      p1Games: 0,
      p2Games: 0,
      currentGame: {
        p1Points: 0,
        p2Points: 0,
        isDeuce: false,
        advantage: null,
        isTiebreak: false,
        tiebreakP1: 0,
        tiebreakP2: 0,
        servingPlayer: 'p1',
      },
      setComplete: false,
      winner: null,
      setId: '',
      startedAt: new Date(),
    },
    completedSets: [],
    sessionNotes: '',
    sessionId: '',
    isActive: false,
  });
  
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [pulsingPlayer, setPulsingPlayer] = useState<string | null>(null);
  const { toast } = useToast();
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [useBackCamera, setUseBackCamera] = useState(true);
  
  const roomDocRef = useMemo(() => doc(db, 'rooms', 'dhwanish-raj'), []);

  // Tennis scoring helpers
  const getPointDisplay = (points: number) => {
    if (points === 0) return 'Love';
    if (points === 1) return '15';
    if (points === 2) return '30';
    if (points === 3) return '40';
    return points.toString();
  };

  const getScoreDisplay = () => {
    const game = sessionState.currentSet.currentGame;
    
    if (game.isTiebreak) {
      return `${game.tiebreakP1}-${game.tiebreakP2}`;
    }
    
    if (game.isDeuce) {
      return 'Deuce';
    }
    
    if (game.advantage) {
      return `Advantage ${game.advantage === 'p1' ? players[0]?.name : players[1]?.name}`;
    }
    
    return `${getPointDisplay(game.p1Points)}-${getPointDisplay(game.p2Points)}`;
  };

  const addPoint = async (playerId: 'p1' | 'p2') => {
    if (sessionState.currentSet.setComplete) return;

    // Optimistic UI update
    setSessionState(prev => {
      const newState = { ...prev };
      const currentSet = { ...newState.currentSet };
      const currentGame = { ...currentSet.currentGame };
      
      if (currentGame.isTiebreak) {
        // Tiebreak scoring
        if (playerId === 'p1') {
          currentGame.tiebreakP1++;
        } else {
          currentGame.tiebreakP2++;
        }
        
        // Check tiebreak win (first to 7, win by 2)
        if (currentGame.tiebreakP1 >= 7 && currentGame.tiebreakP1 - currentGame.tiebreakP2 >= 2) {
          currentSet.p1Games++;
          currentGame.isTiebreak = false;
          currentGame.tiebreakP1 = 0;
          currentGame.tiebreakP2 = 0;
          currentGame.p1Points = 0;
          currentGame.p2Points = 0;
          currentGame.isDeuce = false;
          currentGame.advantage = null;
          currentGame.servingPlayer = currentGame.servingPlayer === 'p1' ? 'p2' : 'p1';
        } else if (currentGame.tiebreakP2 >= 7 && currentGame.tiebreakP2 - currentGame.tiebreakP1 >= 2) {
          currentSet.p2Games++;
          currentGame.isTiebreak = false;
          currentGame.tiebreakP1 = 0;
          currentGame.tiebreakP2 = 0;
          currentGame.p1Points = 0;
          currentGame.p2Points = 0;
          currentGame.isDeuce = false;
          currentGame.advantage = null;
          currentGame.servingPlayer = currentGame.servingPlayer === 'p1' ? 'p2' : 'p1';
        }
      } else {
        // Regular game scoring
        if (playerId === 'p1') {
          currentGame.p1Points++;
        } else {
          currentGame.p2Points++;
        }
        
        // Check for deuce
        if (currentGame.p1Points >= 3 && currentGame.p2Points >= 3 && currentGame.p1Points === currentGame.p2Points) {
          currentGame.isDeuce = true;
          currentGame.advantage = null;
        } else if (currentGame.isDeuce) {
          // Handle advantage
          if (currentGame.p1Points > currentGame.p2Points) {
            currentGame.advantage = 'p1';
          } else if (currentGame.p2Points > currentGame.p1Points) {
            currentGame.advantage = 'p2';
          } else {
            currentGame.isDeuce = true;
            currentGame.advantage = null;
          }
        }
        
        // Check game win
        const p1WinsGame = currentGame.p1Points >= 4 && currentGame.p1Points - currentGame.p2Points >= 2;
        const p2WinsGame = currentGame.p2Points >= 4 && currentGame.p2Points - currentGame.p1Points >= 2;
        
        if (p1WinsGame || p2WinsGame) {
          if (p1WinsGame) {
            currentSet.p1Games++;
          } else {
            currentSet.p2Games++;
          }
          
          // Reset points for next game
          currentGame.p1Points = 0;
          currentGame.p2Points = 0;
          currentGame.isDeuce = false;
          currentGame.advantage = null;
          
          // Switch serving player
          currentGame.servingPlayer = currentGame.servingPlayer === 'p1' ? 'p2' : 'p1';
        }
      }
      
      // Check for tiebreak at 6-6
      if (currentSet.p1Games === 6 && currentSet.p2Games === 6 && !currentGame.isTiebreak) {
        currentGame.isTiebreak = true;
        currentGame.p1Points = 0;
        currentGame.p2Points = 0;
        currentGame.isDeuce = false;
        currentGame.advantage = null;
      }
      
      // Check set win
      const p1WinsSet = currentSet.p1Games >= 6 && currentSet.p1Games - currentSet.p2Games >= 2;
      const p2WinsSet = currentSet.p2Games >= 6 && currentSet.p2Games - currentSet.p1Games >= 2;
      
      if (p1WinsSet || p2WinsSet) {
        currentSet.setComplete = true;
        currentSet.winner = p1WinsSet ? 'p1' : 'p2';
        
        // Add completed set to history
        const setResult: SetResult = {
          id: currentSet.setId,
          p1Games: currentSet.p1Games,
          p2Games: currentSet.p2Games,
          winner: currentSet.winner,
          completedAt: new Date(),
          notes: newState.sessionNotes,
        };
        
        newState.completedSets.push(setResult);
        
        // Update player stats
        setPlayers(prev => prev.map((player, index) => {
          const playerId = index === 0 ? 'p1' : 'p2';
          if (playerId === currentSet.winner) {
            return { ...player, setsWon: player.setsWon + 1 };
          }
          return player;
        }));
      }
      
      currentSet.currentGame = currentGame;
      newState.currentSet = currentSet;
      return newState;
    });

    // Save state to Firestore
    try {
      const currentSessionRef = doc(collection(roomDocRef, 'currentSession'));
      await setDoc(currentSessionRef, {
        sessionState: {
          ...sessionState,
          currentSet: {
            ...sessionState.currentSet,
            currentGame: {
              ...sessionState.currentSet.currentGame,
              // Update with new point
              p1Points: playerId === 'p1' ? sessionState.currentSet.currentGame.p1Points + 1 : sessionState.currentSet.currentGame.p1Points,
              p2Points: playerId === 'p2' ? sessionState.currentSet.currentGame.p2Points + 1 : sessionState.currentSet.currentGame.p2Points,
            }
          }
        },
        lastUpdated: serverTimestamp(),
      });
    } catch (error) {
      console.error('Failed to save state:', error);
    }

    // Trigger pulse animation
    setPulsingPlayer(playerId === 'p1' ? players[0]?.name : players[1]?.name);
    setTimeout(() => setPulsingPlayer(null), 600);
  };

  const startNewSet = () => {
    const newSetId = `set-${Date.now()}`;
    setSessionState(prev => ({
      ...prev,
      currentSet: {
        p1Games: 0,
        p2Games: 0,
        currentGame: {
          p1Points: 0,
          p2Points: 0,
          isDeuce: false,
          advantage: null,
          isTiebreak: false,
          tiebreakP1: 0,
          tiebreakP2: 0,
          servingPlayer: prev.currentSet.currentGame.servingPlayer === 'p1' ? 'p2' : 'p1', // Alternate serving
        },
        setComplete: false,
        winner: null,
        setId: newSetId,
        startedAt: new Date(),
      },
      sessionNotes: '',
      sessionId: prev.sessionId || `session-${Date.now()}`,
      isActive: true,
    }));
    toast({ title: 'New Set Started', description: 'Ready to play!' });
  };

  const saveSession = async () => {
    if (sessionState.completedSets.length === 0) {
      toast({ title: 'No sets to save', description: 'Complete at least one set first', variant: 'destructive' });
      return;
    }

    try {
      const matchesColRef = collection(roomDocRef, 'matches');
      const sessionRef = doc(matchesColRef);
      
      // Determine session winner (most sets won)
      const p1SetsWon = sessionState.completedSets.filter(s => s.winner === 'p1').length;
      const p2SetsWon = sessionState.completedSets.filter(s => s.winner === 'p2').length;
      const sessionWinner = p1SetsWon > p2SetsWon ? 'p1' : 'p2';
      
      const finalScore = sessionState.completedSets.map(set => 
        `${set.p1Games}-${set.p2Games}`
      ).join(', ');
      
      await setDoc(sessionRef, {
        winnerId: sessionWinner,
        notes: sessionState.sessionNotes,
        createdAt: serverTimestamp(),
        finalScore: finalScore,
        setResults: sessionState.completedSets,
        videoUrl: null,
      });

      // Update totals
      const todayKey = new Date().toISOString().slice(0, 10);
      const totalKey = sessionWinner === 'p1' ? 'totals.p1' : 'totals.p2';
      const dailyKey = sessionWinner === 'p1' ? `daily.${todayKey}.p1` : `daily.${todayKey}.p2`;
      
      await updateDoc(roomDocRef, {
        [totalKey]: increment(1),
        [dailyKey]: increment(1),
        'players.p1': 'Dhwanish',
        'players.p2': 'Raj',
      } as any);

      // Reset session
      setSessionState({
        currentSet: {
          p1Points: 0,
          p2Points: 0,
          p1Games: 0,
          p2Games: 0,
          isDeuce: false,
          advantage: null,
          isTiebreak: false,
          tiebreakP1: 0,
          tiebreakP2: 0,
          servingPlayer: 'p1',
          setComplete: false,
          winner: null,
        },
        completedSets: [],
        sessionNotes: '',
      });

      toast({ title: 'Session Saved!', description: `${sessionWinner === 'p1' ? players[0]?.name : players[1]?.name} won the session!` });
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to save session', variant: 'destructive' });
    }
  };

  const discardSession = () => {
    setSessionState({
      currentSet: {
        p1Points: 0,
        p2Points: 0,
        p1Games: 0,
        p2Games: 0,
        isDeuce: false,
        advantage: null,
        isTiebreak: false,
        tiebreakP1: 0,
        tiebreakP2: 0,
        servingPlayer: 'p1',
        setComplete: false,
        winner: null,
      },
      completedSets: [],
      sessionNotes: '',
    });
    toast({ title: 'Session Discarded', description: 'Started fresh!' });
  };

  // Recording controls
  const startRecording = async () => {
    try {
      const constraints = {
        video: {
          facingMode: useBackCamera ? 'environment' : 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: true
      };
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9,opus' });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        setRecordedBlob(blob);
        setRecordingUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach(t => t.stop());
      };
      recorder.start();
      setMediaRecorder(recorder);
      setIsRecording(true);
      toast({ title: 'Recording started' });
    } catch {
      toast({ title: 'Camera/Mic error', description: 'Permission denied or unavailable', variant: 'destructive' });
    }
  };

  const stopRecording = () => {
    if (mediaRecorder && isRecording) {
      mediaRecorder.stop();
      setIsRecording(false);
      toast({ title: 'Recording stopped' });
    }
  };

  const discardRecording = () => {
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    setRecordedBlob(null);
    setRecordingUrl(null);
  };

  // Load current session state from Firestore
  const loadCurrentSession = async () => {
    try {
      const currentSessionRef = doc(collection(roomDocRef, 'currentSession'), 'active');
      const snap = await getDoc(currentSessionRef);
      
      if (snap.exists()) {
        const data = snap.data();
        const savedState = data.sessionState as SessionState;
        
        // Convert Firestore timestamps back to Date objects
        if (savedState.currentSet.startedAt && typeof savedState.currentSet.startedAt === 'object') {
          savedState.currentSet.startedAt = savedState.currentSet.startedAt.toDate();
        }
        
        setSessionState(savedState);
        toast({ title: 'Session Resumed', description: 'Continuing from where you left off!' });
      }
    } catch (error) {
      console.error('Failed to load session:', error);
    }
  };

  // Sign in anonymously and subscribe to Firestore updates
  useEffect(() => {
    signInAnonymously(auth).catch(() => {});
    
    const unsubRoom = onSnapshot(roomDocRef, (snap) => {
      if (!snap.exists()) {
        runTransaction(db, async (transaction) => {
          transaction.set(roomDocRef, {
            players: { p1: 'Dhwanish', p2: 'Raj' },
            totals: { p1: 0, p2: 0 },
            daily: {},
          });
        });
        return;
      }
      const data = snap.data() as any;
      const names = [data.players?.p1 ?? 'Dhwanish', data.players?.p2 ?? 'Raj'];
      const todayKey = new Date().toISOString().slice(0, 10);
      const todayCounts = data.daily?.[todayKey] ?? { p1: 0, p2: 0 };
      setPlayers([
        { name: names[0], todayWins: todayCounts.p1 ?? 0, totalWins: data.totals?.p1 ?? 0, setsWon: 0 },
        { name: names[1], todayWins: todayCounts.p2 ?? 0, totalWins: data.totals?.p2 ?? 0, setsWon: 0 },
      ]);
    });

    const matchesColRef = collection(roomDocRef, 'matches');
    const q = query(matchesColRef, orderBy('createdAt', 'desc'));
    const unsubMatches = onSnapshot(q, (qs) => {
      const items: MatchItem[] = qs.docs.map((d) => {
        const data = d.data() as any;
        return {
          id: d.id,
          winnerId: (data.winnerId as 'p1' | 'p2') ?? 'p1',
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          notes: data.notes ?? '',
          adjustment: data.adjustment ?? false,
          finalScore: data.finalScore ?? '',
          setResults: data.setResults ?? [],
        };
      });
      setMatches(items);
    });

    // Load current session state
    loadCurrentSession();

    return () => {
      unsubRoom();
      unsubMatches();
    };
  }, [roomDocRef]);

  return (
    <div className="min-h-screen bg-gradient-court p-4 max-w-md mx-auto">
      {/* Header */}
      <div className="text-center mb-8">
        <h1 className="text-3xl font-bold text-tennis-green mb-2">🎾 Tennis Duo</h1>
        <p className="text-muted-foreground">Set-Based Scoring</p>
      </div>

      {/* Current Set Display */}
      <Card className="bg-court-surface border-border shadow-card-tennis mb-6">
        <CardHeader>
          <CardTitle className="text-center text-net-white">
            {sessionState.currentSet.setComplete ? (
              <div className="text-2xl text-tennis-green">
                🏆 Set Won by {sessionState.currentSet.winner === 'p1' ? players[0]?.name : players[1]?.name}!
              </div>
            ) : (
              <div className="text-lg">Current Set - Games: {sessionState.currentSet.p1Games}-{sessionState.currentSet.p2Games}</div>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center space-y-4">
            {/* Current Game Score */}
            <div className="text-xl text-net-white">
              {getScoreDisplay()}
            </div>
            
            {/* Serving Indicator */}
            <div className="text-sm text-muted-foreground">
              Serving: {sessionState.currentSet.currentGame.servingPlayer === 'p1' ? players[0]?.name : players[1]?.name}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Completed Sets Cards */}
      {sessionState.completedSets.length > 0 && (
        <Card className="bg-court-surface border-border shadow-card-tennis mb-6">
          <CardHeader>
            <CardTitle className="text-lg text-net-white">Completed Sets</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3">
              {sessionState.completedSets.map((set, index) => (
                <div key={set.id} className="flex items-center justify-between p-3 bg-background/10 rounded-lg border border-border/50">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-tennis-green text-court-dark rounded-full flex items-center justify-center font-bold">
                      {index + 1}
                    </div>
                    <div>
                      <div className="font-semibold text-net-white">
                        {set.p1Games}-{set.p2Games}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        Won by {set.winner === 'p1' ? players[0]?.name : players[1]?.name}
                      </div>
                    </div>
                  </div>
                  <Trophy className="w-5 h-5 text-tennis-green" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Player Stats */}
      <div className="grid grid-cols-2 gap-4 mb-6">
        {players.map((player, index) => {
          const playerId = index === 0 ? 'p1' : 'p2';
          const isPulsing = pulsingPlayer === player.name;
          
          return (
            <Card 
              key={player.name} 
              className={`bg-court-surface border-border shadow-card-tennis transition-all duration-300 ${
                isPulsing ? 'animate-score-pulse' : ''
              }`}
            >
              <CardHeader className="pb-3">
                <CardTitle className="text-lg text-center text-net-white">{player.name}</CardTitle>
              </CardHeader>
              <CardContent className="text-center space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-center gap-2">
                    <Trophy className="w-4 h-4 text-tennis-green" />
                    <span className="text-sm text-muted-foreground">Sets Today</span>
                  </div>
                  <div className="text-2xl font-bold text-tennis-green">{player.setsWon}</div>
                </div>
                
                <div className="space-y-2">
                  <div className="flex items-center justify-center gap-2">
                    <Calendar className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Total Sessions</span>
                  </div>
                  <div className="text-xl font-semibold text-net-white">{player.totalWins}</div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Action Buttons */}
      <div className="space-y-4 mb-6">
        {/* Point Buttons */}
        {!sessionState.currentSet.setComplete && (
          <div className="grid grid-cols-2 gap-4">
            {players.map((player, index) => {
              const playerId = index === 0 ? 'p1' : 'p2';
              return (
                <Button
                  key={player.name}
                  onClick={() => addPoint(playerId)}
                  className="h-14 text-lg font-semibold bg-tennis-green hover:bg-tennis-green-dim text-court-dark shadow-tennis border-0 transition-all duration-200 hover:scale-105"
                >
                  Point {player.name}
                </Button>
              );
            })}
          </div>
        )}

        {/* Set Control Buttons */}
        <div className="flex gap-2">
          {sessionState.currentSet.setComplete ? (
            <Button
              onClick={startNewSet}
              className="flex-1 h-12 bg-tennis-green hover:bg-tennis-green-dim text-court-dark"
            >
              <Plus className="w-4 h-4 mr-2" />
              New Set
            </Button>
          ) : (
            <Button
              onClick={startNewSet}
              variant="outline"
              className="flex-1 h-12"
              disabled
            >
              <Plus className="w-4 h-4 mr-2" />
              New Set
            </Button>
          )}
          
          {sessionState.completedSets.length > 0 && (
            <Button
              onClick={saveSession}
              className="flex-1 h-12 bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Trophy className="w-4 h-4 mr-2" />
              Save Session
            </Button>
          )}
        </div>

        {/* Resume Session Button */}
        {!sessionState.isActive && (
          <div className="flex gap-2">
            <Button
              onClick={loadCurrentSession}
              variant="outline"
              className="flex-1 h-12"
            >
              <RotateCcw className="w-4 h-4 mr-2" />
              Resume Session
            </Button>
          </div>
        )}

        {/* Session Management */}
        {sessionState.completedSets.length > 0 && (
          <div className="flex gap-2">
            <Button
              onClick={discardSession}
              variant="destructive"
              className="flex-1 h-12"
            >
              <Minus className="w-4 h-4 mr-2" />
              Discard Session
            </Button>
          </div>
        )}
        
        {/* Recording Controls */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            {!isRecording ? (
              <Button onClick={startRecording} className="flex-1 h-12">Start Recording</Button>
            ) : (
              <Button onClick={stopRecording} variant="destructive" className="flex-1 h-12">Stop Recording</Button>
            )}
            {recordingUrl && (
              <Button onClick={discardRecording} variant="secondary" className="h-12">Discard</Button>
            )}
            {recordedBlob && (
              <a
                download={`tennis-duo-${Date.now()}.webm`}
                href={recordingUrl ?? '#'}
                className="inline-flex items-center justify-center h-12 px-4 rounded-md bg-primary text-primary-foreground hover:opacity-90"
              >
                Save Video
              </a>
            )}
          </div>
          
          {/* Camera Switch */}
          <div className="flex items-center justify-center gap-2">
            <Button
              onClick={() => setUseBackCamera(!useBackCamera)}
              variant="outline"
              size="sm"
              className="text-xs"
            >
              📷 {useBackCamera ? 'Back Camera' : 'Front Camera'}
            </Button>
            <span className="text-xs text-muted-foreground">
              {useBackCamera ? 'Recording away from you' : 'Recording toward you'}
            </span>
          </div>
        </div>

        {recordingUrl && (
          <div className="space-y-2">
            <video src={recordingUrl} controls className="w-full rounded-md" playsInline />
            <div className="flex items-center gap-2">
              <Label htmlFor="playbackRate" className="text-sm text-muted-foreground">Speed</Label>
              <select id="playbackRate" className="bg-input border-border text-foreground rounded px-2 py-1" onChange={(e) => {
                const v = document.querySelector('video');
                if (v) v.playbackRate = Number(e.target.value);
              }} defaultValue="1">
                <option value="0.25">0.25x</option>
                <option value="0.5">0.5x</option>
                <option value="0.75">0.75x</option>
                <option value="1">1x</option>
                <option value="1.5">1.5x</option>
                <option value="2">2x</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Session Notes */}
      <Card className="bg-court-surface border-border shadow-card-tennis mb-6">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2 text-net-white">
            <FileText className="w-5 h-5" />
            Session Notes
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Label htmlFor="sessionNotes" className="text-sm text-muted-foreground">
            Notes for this session
          </Label>
          <Input
            id="sessionNotes"
            value={sessionState.sessionNotes}
            onChange={(e) => setSessionState(prev => ({ ...prev, sessionNotes: e.target.value }))}
            placeholder="e.g., Great rallies, windy conditions..."
            className="mt-2 bg-input border-border text-foreground placeholder:text-muted-foreground focus:ring-tennis-green focus:border-tennis-green"
            maxLength={200}
          />
        </CardContent>
      </Card>

      {/* Session History */}
      <Card className="bg-court-surface border-border shadow-card-tennis">
        <CardHeader>
          <CardTitle className="text-lg text-net-white">Session History</CardTitle>
        </CardHeader>
        <CardContent>
          {matches.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">No sessions yet. Start playing! 🎾</p>
          ) : (
            <div className="space-y-3 max-h-60 overflow-y-auto">
              {matches.map((match) => (
                <div
                  key={match.id}
                  className="flex items-center justify-between p-3 bg-background/10 rounded-lg border border-border/50"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Trophy className="w-4 h-4 text-tennis-green" />
                      <span className="font-semibold text-net-white">{match.winnerId === 'p1' ? players[0]?.name : players[1]?.name}</span>
                      {match.adjustment && (
                        <span className="text-xs text-muted-foreground">(adjustment)</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {match.finalScore && `Sets: ${match.finalScore}`}
                    </div>
                    {match.notes && (
                      <div className="text-sm text-muted-foreground mt-1 italic">
                        "{match.notes}"
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default TennisDuo;