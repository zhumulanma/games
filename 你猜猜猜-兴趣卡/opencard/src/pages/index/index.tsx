import { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Image } from "@tarojs/components";
import { useCardTaro, useReady, useDidShow } from "@tarojs/taro";
import { navigateToMiniProgram } from "@open-dy/vibecoding-sdk-opencard/interest-card/runtime/opencard";
import {
  SODA_CRATE_CLOSED,
  SODA_CRATE_OPEN,
  SODA_FLAVOR_MAP,
  type SodaId,
} from "@/soda-assets";
import "./index.css";

const ITEM_IDS: SodaId[] = ["cola", "lemon", "soda", "grape", "peach", "lime"];
const ROUND_SIZE = 3;
const MAX_HISTORY = 6;
const miniAppPreloadAppList = [APP_ID].filter((id) => id.length > 0);

function shuffle<T>(list: T[]): T[] {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

interface RoundState {
  secret: SodaId[];
  tray: SodaId[];
}

function createRound(): RoundState {
  const picked = shuffle(ITEM_IDS).slice(0, ROUND_SIZE);
  return { secret: shuffle(picked), tray: shuffle(picked) };
}

export default function IndexPage() {
  const [round, setRound] = useState<RoundState>(() => createRound());
  const [stack, setStack] = useState<SodaId[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [history, setHistory] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<number | null>(null);
  const [phase, setPhase] = useState<"playing" | "cleared">("playing");
  const [elapsed, setElapsed] = useState(0);

  const taroRef = useRef<openCardTaro>();
  const miniAppReadyRef = useRef(false);
  const miniAppShownRef = useRef(false);
  const miniAppPreloadAttemptedRef = useRef(false);

  useEffect(() => {
    if (phase !== "playing") {
      return;
    }
    const timer = setInterval(() => {
      setElapsed((value) => value + 1);
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [phase]);

  const tryPreloadMiniApps = () => {
    if (
      miniAppPreloadAttemptedRef.current ||
      !miniAppReadyRef.current ||
      !miniAppShownRef.current
    ) {
      return;
    }
    const taro = taroRef.current;
    if (!taro) {
      return;
    }
    miniAppPreloadAttemptedRef.current = true;
    if (miniAppPreloadAppList.length === 0) {
      return;
    }
    if (typeof taro.preloadMiniApp !== "function") {
      return;
    }
    try {
      void Promise.resolve(
        taro.preloadMiniApp({ appList: miniAppPreloadAppList }),
      ).catch(() => undefined);
    } catch {
      // preload is best-effort
    }
  };

  useCardTaro((taro) => {
    taroRef.current = taro;
    tryPreloadMiniApps();
  });

  useReady(() => {
    miniAppReadyRef.current = true;
    tryPreloadMiniApps();
  });

  useDidShow(() => {
    miniAppShownRef.current = true;
    tryPreloadMiniApps();
  });

  const handleOpenLanding = useCallback(() => {
    const taro = taroRef.current;
    if (!taro) {
      return;
    }
    try {
      void navigateToMiniProgram(taro, { path: "pages/index/index" }).catch(
        (error: unknown) => {
          console.warn("[soda-card] navigateToMiniProgram failed", error);
        },
      );
    } catch (error) {
      console.warn("[soda-card] navigateToMiniProgram threw", error);
    }
  }, []);

  const handleTrayClick = (id: SodaId) => {
    if (phase !== "playing" || stack.length >= ROUND_SIZE) {
      return;
    }
    if (!round.tray.includes(id)) {
      return;
    }
    setStack((prev) => [...prev, id]);
    setRound((prev) => ({ ...prev, tray: prev.tray.filter((item) => item !== id) }));
  };

  const handleStackClick = (slotIndex: number) => {
    if (phase !== "playing") {
      return;
    }
    const id = stack[slotIndex];
    if (!id) {
      return;
    }
    setStack((prev) => prev.filter((_, index) => index !== slotIndex));
    setRound((prev) => ({ ...prev, tray: [...prev.tray, id] }));
  };

  const handleReset = () => {
    if (phase !== "playing" || stack.length === 0) {
      return;
    }
    setRound((prev) => ({ ...prev, tray: [...prev.tray, ...stack] }));
    setStack([]);
  };

  const handleConfirm = () => {
    if (phase !== "playing" || stack.length !== ROUND_SIZE) {
      return;
    }
    let correct = 0;
    stack.forEach((id, index) => {
      if (round.secret[index] === id) {
        correct += 1;
      }
    });
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setHistory((prev) => [...prev, correct].slice(-MAX_HISTORY));
    setFeedback(correct);
    if (correct === ROUND_SIZE) {
      setPhase("cleared");
    }
  };

  const handleRestart = useCallback(() => {
    setRound(createRound());
    setStack([]);
    setAttempts(0);
    setHistory([]);
    setFeedback(null);
    setPhase("playing");
    setElapsed(0);
  }, []);

  const remaining = ROUND_SIZE - stack.length;
  const canReset = phase === "playing" && stack.length > 0;
  const canConfirm = phase === "playing" && stack.length === ROUND_SIZE;

  let feedbackTitle = "";
  let feedbackTone = "feedback-idle";
  if (feedback !== null) {
    feedbackTitle = `第 ${attempts} 次 · ${feedback}/3 位置正确`;
    feedbackTone = feedback === 0 ? "feedback-miss" : "feedback-partial";
  } else if (remaining > 0) {
    feedbackTitle = `再放 ${remaining} 罐 · 点下方汽水罐`;
    feedbackTone = "feedback-idle";
  } else {
    feedbackTitle = "三罐已就位，点确认堆叠";
    feedbackTone = "feedback-ready";
  }

  const slotIndexes = [ROUND_SIZE - 1, ROUND_SIZE - 2, ROUND_SIZE - 3];

  return (
    <View className="widget-root">
      <View className="widget-header soda-header">
        <View className="soda-header-left">
          <View className="soda-badge">
            <Text className="soda-badge-text">3罐入门局</Text>
          </View>
        </View>
        <View
          className="soda-landing"
          onClick={handleOpenLanding}
          ariaLabel="打开完整四回合挑战"
        >
          <Text className="soda-landing-text">完整挑战</Text>
        </View>
      </View>

      <View
        className="widget-body soda-body"
        __lynx_timing_flag="__lynx_timing_actual_fmp"
      >
        {phase === "cleared" ? (
          <View className="soda-result">
            <View className="result-headline">
              <Text className="result-title">开箱成功</Text>
              <Text className="result-meta">
                {`用时 ${formatTime(elapsed)} · ${attempts} 次尝试`}
              </Text>
            </View>
            <View className="result-sequence">
              <View className="result-seq-label">
                <Text className="result-seq-title">封存顺序</Text>
                <Text className="result-seq-hint">第1罐在底</Text>
              </View>
              <View className="result-seq-cans">
                {round.secret.map((id, index) => (
                  <View key={id} className="secret-item">
                    <View className="secret-thumb">
                      <Image
                        className="secret-img"
                        src={SODA_FLAVOR_MAP[id].src}
                        mode="aspectFit"
                      />
                    </View>
                    <Text className="secret-num">{`第${index + 1}罐`}</Text>
                  </View>
                ))}
              </View>
            </View>
            <View className="result-media">
              <View className="result-art-box">
                <Image
                  className="result-art-img"
                  src={SODA_CRATE_OPEN}
                  mode="aspectFit"
                />
              </View>
            </View>
          </View>
        ) : (
          <View className="soda-play">
            <View className="soda-board">
              <View className="soda-stack">
                <View className="stack-slots">
                  {slotIndexes.map((slotIndex) => {
                    const id = stack[slotIndex];
                    if (id) {
                      const flavor = SODA_FLAVOR_MAP[id];
                      return (
                        <View
                          key={`slot-${slotIndex}`}
                          className="stack-slot stack-slot-filled"
                          onClick={() => handleStackClick(slotIndex)}
                          ariaLabel={`取回${flavor.name}`}
                        >
                          <Image
                            className="stack-can"
                            src={flavor.src}
                            mode="aspectFit"
                          />
                        </View>
                      );
                    }
                    return (
                      <View key={`slot-${slotIndex}`} className="stack-slot stack-slot-empty">
                        <Text className="slot-num">{`${slotIndex + 1}`}</Text>
                      </View>
                    );
                  })}
                </View>
                <View className="stack-base" />
              </View>

              <View className="soda-box-panel">
                <View className="box-stats">
                  <Text className="box-stat-text">{`耗时 ${formatTime(elapsed)}`}</Text>
                  <Text className="box-stat-text">{`尝试 ${attempts}`}</Text>
                </View>
                <View className="box-art">
                  <View className="box-art-box">
                    <Image
                      className="box-art-img"
                      src={SODA_CRATE_CLOSED}
                      mode="aspectFit"
                    />
                  </View>
                </View>
                <View className={`box-feedback ${feedbackTone}`}>
                  <Text className="feedback-title">{feedbackTitle}</Text>
                  <View className="soda-history">
                    <Text className="history-label">记录</Text>
                    {history.length > 0 ? (
                      history.map((value, index) => (
                        <View
                          key={`history-${index}`}
                          className={
                            value === 0
                              ? "history-chip history-chip-zero"
                              : value === ROUND_SIZE
                                ? "history-chip history-chip-perfect"
                                : "history-chip history-chip-partial"
                          }
                        >
                          <Text className="history-chip-text">{`${value}`}</Text>
                        </View>
                      ))
                    ) : (
                      <Text className="history-empty-text">暂无</Text>
                    )}
                  </View>
                </View>
              </View>
            </View>

            <View className="soda-tray">
              {round.tray.length > 0 ? (
                round.tray.map((id) => {
                  const flavor = SODA_FLAVOR_MAP[id];
                  return (
                    <View
                      key={id}
                      className="tray-item"
                      onClick={() => handleTrayClick(id)}
                      ariaLabel={`把${flavor.name}放上立柱`}
                    >
                      <View className="tray-thumb">
                        <Image
                          className="tray-img"
                          src={flavor.src}
                          mode="aspectFit"
                        />
                      </View>
                      <View className="tray-label-row">
                        <Text className="tray-name">{flavor.name}</Text>
                        <Text className="tray-plus">+</Text>
                      </View>
                    </View>
                  );
                })
              ) : (
                <View className="tray-empty">
                  <Text className="tray-empty-text">三罐已就位，点确认堆叠开箱</Text>
                </View>
              )}
            </View>
          </View>
        )}
      </View>

      <View className="widget-footer soda-footer">
        <View className="soda-footer-actions">
          {phase === "cleared" ? (
            <View
              className="soda-btn soda-btn-primary"
              onClick={handleRestart}
              ariaLabel="再来一局"
            >
              <Text className="soda-btn-text soda-btn-text-primary">再来一局</Text>
            </View>
          ) : (
            <View className="soda-footer-row">
              <View
                className={`soda-btn soda-btn-ghost${canReset ? "" : " soda-btn-disabled"}`}
                onClick={handleReset}
                ariaLabel="全部取回"
              >
                <Text className="soda-btn-text">全部取回</Text>
              </View>
              <View
                className={`soda-btn soda-btn-primary${canConfirm ? "" : " soda-btn-disabled"}`}
                onClick={handleConfirm}
                ariaLabel="确认堆叠"
              >
                <Text className="soda-btn-text soda-btn-text-primary">确认堆叠</Text>
              </View>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
