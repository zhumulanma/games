/**
 * 样式强约束（兴趣卡落地页主应用）：
 * 布局、间距、字号、圆角、阴影、颜色等静态视觉必须优先使用 TailwindCSS className；
 * 禁止用成片内联 style 或页面级 SCSS/CSS 承接可用 Tailwind 表达的样式。
 * 内联 style 仅用于运行时动态值（接口背景图、主题色 token、动态定位/尺寸）或必要 Taro 补丁。
 * 禁止固定 px 的 Tailwind 任意值（如 w-[340px]、text-[14px]）；优先 text-xs/sm/base/lg 等标准字号类。
 */
import { useCallback, useEffect, useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import { pageScrollTo } from '@tarojs/taro'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { CustomNavSpace } from '@/components/custom-nav-space'
import {
  SODA_CRATE_OPEN,
  SODA_FLAVOR_MAP,
  SODA_FLAVORS,
  SODA_KEY_ART,
  type SodaId,
} from '@/lib/soda-assets'
import './index.css'

const ITEM_IDS: SodaId[] = ['cola', 'lemon', 'soda', 'grape', 'peach', 'lime']
const ROUND_SIZES = [3, 4, 5, 6]
const MAX_HISTORY = 6

type Stage = 'home' | 'playing' | 'roundClear' | 'victory'

interface RoundSetup {
  secret: SodaId[]
  tray: SodaId[]
}

interface RoundStat {
  size: number
  attempts: number
  seconds: number
}

function shuffle<T>(list: T[]): T[] {
  const arr = list.slice()
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

function createRound(size: number): RoundSetup {
  const picked = shuffle(ITEM_IDS).slice(0, size)
  return { secret: shuffle(picked), tray: shuffle(picked) }
}

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export default function Index() {
  const [stage, setStage] = useState<Stage>('home')
  const [roundIndex, setRoundIndex] = useState(0)
  const [secret, setSecret] = useState<SodaId[]>([])
  const [tray, setTray] = useState<SodaId[]>([])
  const [stack, setStack] = useState<SodaId[]>([])
  const [attempts, setAttempts] = useState(0)
  const [history, setHistory] = useState<number[]>([])
  const [feedback, setFeedback] = useState<number | null>(null)
  const [roundStats, setRoundStats] = useState<RoundStat[]>([])
  const [elapsed, setElapsed] = useState(0)
  const [roundStart, setRoundStart] = useState(0)

  const currentSize = ROUND_SIZES[roundIndex]

  useEffect(() => {
    if (stage !== 'playing') {
      return
    }
    const timer = setInterval(() => {
      setElapsed((value) => value + 1)
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [stage])

  useEffect(() => {
    void pageScrollTo({ scrollTop: 0, duration: 0 })
  }, [stage, roundIndex])

  const startChallenge = useCallback(() => {
    const setup = createRound(ROUND_SIZES[0])
    setRoundIndex(0)
    setSecret(setup.secret)
    setTray(setup.tray)
    setStack([])
    setAttempts(0)
    setHistory([])
    setFeedback(null)
    setRoundStats([])
    setElapsed(0)
    setRoundStart(0)
    setStage('playing')
  }, [])

  const handleTrayClick = (id: SodaId) => {
    if (stage !== 'playing' || stack.length >= currentSize) {
      return
    }
    if (!tray.includes(id)) {
      return
    }
    setStack((prev) => [...prev, id])
    setTray((prev) => prev.filter((item) => item !== id))
  }

  const handleStackClick = (slotIndex: number) => {
    if (stage !== 'playing') {
      return
    }
    const id = stack[slotIndex]
    if (!id) {
      return
    }
    setStack((prev) => prev.filter((_, index) => index !== slotIndex))
    setTray((prev) => [...prev, id])
  }

  const handleReset = () => {
    if (stage !== 'playing' || stack.length === 0) {
      return
    }
    setTray((prev) => [...prev, ...stack])
    setStack([])
  }

  const handleConfirm = () => {
    if (stage !== 'playing' || stack.length !== currentSize) {
      return
    }
    let correct = 0
    stack.forEach((id, index) => {
      if (secret[index] === id) {
        correct += 1
      }
    })
    const nextAttempts = attempts + 1
    setAttempts(nextAttempts)
    setHistory((prev) => [...prev, correct].slice(-MAX_HISTORY))
    setFeedback(correct)
    if (correct === currentSize) {
      const stat: RoundStat = {
        size: currentSize,
        attempts: nextAttempts,
        seconds: Math.max(0, elapsed - roundStart),
      }
      setRoundStats((prev) => [...prev, stat])
      setStage(roundIndex >= ROUND_SIZES.length - 1 ? 'victory' : 'roundClear')
    }
  }

  const handleNextRound = () => {
    if (stage !== 'roundClear') {
      return
    }
    const nextIndex = roundIndex + 1
    const setup = createRound(ROUND_SIZES[nextIndex])
    setRoundIndex(nextIndex)
    setSecret(setup.secret)
    setTray(setup.tray)
    setStack([])
    setAttempts(0)
    setHistory([])
    setFeedback(null)
    setRoundStart(elapsed)
    setStage('playing')
  }

  const canConfirm = stage === 'playing' && stack.length === currentSize
  const remaining = currentSize - stack.length
  const totalAttempts = roundStats.reduce((acc, stat) => acc + stat.attempts, 0)
  const totalSeconds = roundStats.reduce((acc, stat) => acc + stat.seconds, 0)
  const lastStat = roundStats.length > 0 ? roundStats[roundStats.length - 1] : null

  let feedbackToneClass = 'soda-feedback-box'
  let feedbackNumber = '?'
  let feedbackTitle = '等待确认'
  let feedbackDesc = `还差 ${remaining} 罐上立柱`
  if (feedback !== null) {
    feedbackNumber = `${feedback}`
    feedbackTitle = '个位置正确'
    feedbackDesc =
      feedback === 0
        ? '一个都没对上，换个思路'
        : feedback === currentSize
          ? '全部命中，神秘箱开启'
          : '不告诉你具体是哪几个'
    feedbackToneClass =
      feedback === 0
        ? 'soda-feedback-box soda-feedback-miss'
        : feedback === currentSize
          ? 'soda-feedback-box soda-feedback-perfect'
          : 'soda-feedback-box soda-feedback-partial'
  } else if (stack.length === currentSize) {
    feedbackDesc = '点「确认堆叠」开箱'
  }

  const slotIndexes: number[] = []
  for (let i = currentSize - 1; i >= 0; i -= 1) {
    slotIndexes.push(i)
  }

  return (
    <View className="soda-page flex min-h-screen flex-col">
      <CustomNavSpace />
      <View className="flex flex-col px-4 pb-10 pt-2">
        {stage === 'home' ? (
          <View className="flex flex-col pt-2">
            <View className="soda-eyebrow self-start">
              <Text className="text-xs font-semibold text-teal-300">汽水推理局 · 四回合挑战</Text>
            </View>
            <View className="mt-4 flex flex-col">
              <Text className="soda-title block text-3xl font-black leading-tight">把汽水罐</Text>
              <Text className="soda-title block text-3xl font-black leading-tight">排成唯一顺序</Text>
            </View>
            <Text className="mt-3 block text-sm leading-6 text-slate-300">
              神秘箱里竖排封着几罐汽水，每次确认只告诉你几个位置正确。从 3 罐到 6 罐，四回合全部开箱。
            </Text>
            <View className="soda-hero mt-5 w-full overflow-hidden rounded-2xl">
              <Image className="block h-full w-full" src={SODA_KEY_ART} mode="aspectFill" />
            </View>
            <View className="mt-4 flex flex-row flex-wrap gap-2">
              <View className="soda-pill">
                <Text className="text-xs font-semibold text-amber-200">3 → 6 罐</Text>
              </View>
              <View className="soda-pill">
                <Text className="text-xs font-semibold text-amber-200">四回合挑战</Text>
              </View>
              <View className="soda-pill">
                <Text className="text-xs font-semibold text-amber-200">计时 + 尝试次数</Text>
              </View>
            </View>
            <Button className="soda-primary-btn mt-5 h-12 w-full rounded-full" onClick={startChallenge}>
              <Text className="text-base font-bold text-amber-950">开始挑战</Text>
            </Button>
            <Text className="mt-2 block text-center text-xs text-slate-400">
              猜中即开箱，看看你能用几次？
            </Text>
          </View>
        ) : null}

        {stage === 'playing' ? (
          <View className="flex flex-col pt-1">
            <View className="flex flex-row items-center justify-between">
              <Text className="text-xs font-semibold text-teal-300">汽水推理局 · 四回合挑战</Text>
              <Text className="text-xs font-semibold text-slate-300">{`第 ${roundIndex + 1} / 4 回合`}</Text>
            </View>
            <View className="mt-3 flex flex-row gap-2">
              <View className="soda-hud-chip flex flex-1 flex-col items-center justify-center">
                <Text className="text-xs text-slate-400">罐数</Text>
                <Text className="mt-1 block text-lg font-black text-white">{`${currentSize}`}</Text>
              </View>
              <View className="soda-hud-chip flex flex-1 flex-col items-center justify-center">
                <Text className="text-xs text-slate-400">尝试</Text>
                <Text className="mt-1 block text-lg font-black text-amber-300">{`${attempts}`}</Text>
              </View>
              <View className="soda-hud-chip flex flex-1 flex-col items-center justify-center">
                <Text className="text-xs text-slate-400">用时</Text>
                <Text className="mt-1 block text-lg font-black text-white">{formatTime(elapsed)}</Text>
              </View>
            </View>

            <View className="soda-board mt-3 flex flex-row items-stretch gap-3">
              <View className="soda-pedestal flex w-1/3 shrink-0 flex-col items-center">
                <View className="flex w-full flex-1 flex-col gap-2">
                  {slotIndexes.map((slotIndex) => {
                    const id = stack[slotIndex]
                    if (id) {
                      const flavor = SODA_FLAVOR_MAP[id]
                      return (
                        <View
                          key={`slot-${slotIndex}`}
                          className="soda-slot soda-slot-filled flex flex-1 flex-row items-center justify-center"
                          onClick={() => handleStackClick(slotIndex)}
                          ariaLabel={`取回${flavor.name}`}
                        >
                          <View className="soda-slot-thumb h-full shrink-0">
                            <Image className="block h-full w-full" src={flavor.src} mode="aspectFit" />
                          </View>
                        </View>
                      )
                    }
                    return (
                      <View
                        key={`slot-${slotIndex}`}
                        className="soda-slot flex flex-1 flex-row items-center justify-center"
                      >
                        <Text className="text-sm font-bold text-slate-500">{`${slotIndex + 1}`}</Text>
                      </View>
                    )
                  })}
                </View>
                <View className="soda-pedestal-base mt-2 shrink-0" />
              </View>

              <View className="flex min-w-0 flex-1 flex-col gap-2">
                <View className={`${feedbackToneClass} flex shrink-0 flex-row items-center gap-3 rounded-2xl px-3 py-2`}>
                  <View className="soda-feedback-number flex shrink-0 flex-row items-center justify-center">
                    <Text className="text-lg font-black text-white">{feedbackNumber}</Text>
                  </View>
                  <View className="flex min-w-0 flex-1 flex-col">
                    <Text className="block text-sm font-bold text-white">{feedbackTitle}</Text>
                    <Text className="block text-xs text-slate-300">{feedbackDesc}</Text>
                  </View>
                </View>

                <View className="flex shrink-0 flex-row items-center gap-1.5">
                  <Text className="text-xs text-slate-500">记录</Text>
                  {history.length > 0 ? (
                    history.map((value, index) => (
                      <View
                        key={`history-${index}`}
                        className="soda-history-chip flex shrink-0 flex-row items-center justify-center"
                      >
                        <Text className="text-xs font-bold text-white">{`${value}`}</Text>
                      </View>
                    ))
                  ) : (
                    <Text className="text-xs text-slate-500">暂无记录</Text>
                  )}
                </View>

                <View className="flex min-h-0 flex-1 flex-col gap-2">
                  {tray.length > 0 ? (
                    tray.map((id) => {
                      const flavor = SODA_FLAVOR_MAP[id]
                      return (
                        <View
                          key={id}
                          className="soda-tray-row flex min-h-0 flex-1 flex-row items-center gap-3 rounded-xl px-2 py-1"
                          onClick={() => handleTrayClick(id)}
                          ariaLabel={`把${flavor.name}放上立柱`}
                        >
                          <View className="soda-tray-thumb h-full shrink-0 overflow-hidden">
                            <Image className="block h-full w-full" src={flavor.src} mode="aspectFit" />
                          </View>
                          <View className="flex min-w-0 flex-1 flex-col">
                            <Text className="soda-tray-name block w-full text-sm font-semibold text-white">
                              {flavor.name}
                            </Text>
                            <Text className="block text-xs text-slate-400">点击放上立柱</Text>
                          </View>
                          <Text className="soda-plus shrink-0 text-base font-bold text-amber-300">+</Text>
                        </View>
                      )
                    })
                  ) : (
                    <View className="soda-tray-empty flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-xl p-3">
                      <View className="soda-tray-empty-art flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-xl">
                        <Image className="block h-full w-full" src={SODA_KEY_ART} mode="aspectFit" />
                      </View>
                      <Text className="block shrink-0 text-center text-xs text-slate-200">
                        全部上立柱了，点「确认堆叠」开箱
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>

            <View className="mt-4 flex shrink-0 flex-row gap-3">
              <Button
                variant="ghost"
                className={`soda-ghost-btn h-11 flex-1 rounded-xl border border-white/20 bg-white/10 text-slate-100${stack.length === 0 ? ' soda-btn-muted' : ''}`}
                onClick={handleReset}
              >
                <Text className="text-sm font-bold text-slate-100">全部取回</Text>
              </Button>
              <Button
                className={`soda-primary-btn h-11 flex-1 rounded-xl${canConfirm ? '' : ' soda-btn-muted'}`}
                onClick={handleConfirm}
              >
                <Text className="text-sm font-bold text-amber-950">确认堆叠</Text>
              </Button>
            </View>
          </View>
        ) : null}

        {stage === 'roundClear' ? (
          <View className="flex flex-col items-center pt-3">
            <Text className="text-xs font-semibold text-teal-300">{`第 ${roundIndex + 1} / 4 回合通过`}</Text>
            <View className="soda-hero mt-4 w-3/5 overflow-hidden rounded-2xl">
              <Image className="block h-full w-full" src={SODA_CRATE_OPEN} mode="aspectFill" />
            </View>
            <Text className="soda-result-title mt-4 block text-2xl font-black">神秘箱开启</Text>
            <Text className="mt-1 block text-sm text-slate-300">
              {`${currentSize} 罐 · ${lastStat?.attempts ?? attempts} 次尝试 · ${formatTime(lastStat?.seconds ?? 0)}`}
            </Text>
            <Text className="mt-4 block text-xs font-semibold text-teal-300">封存顺序 · 第1罐在立柱底</Text>
            <View className="mt-2 flex flex-row items-start justify-center gap-3">
              {secret.map((id, index) => (
                <View key={id} className="flex shrink-0 flex-col items-center">
                  <View className="soda-secret-thumb h-14 w-14 overflow-hidden rounded-xl">
                    <Image className="block h-full w-full" src={SODA_FLAVOR_MAP[id].src} mode="aspectFit" />
                  </View>
                  <Text className="mt-1 block text-xs text-slate-300">{`第${index + 1}罐`}</Text>
                  <Text className="block text-xs text-slate-400">{SODA_FLAVOR_MAP[id].name}</Text>
                </View>
              ))}
            </View>
            <Button className="soda-primary-btn mt-5 h-12 w-full rounded-full" onClick={handleNextRound}>
              <Text className="text-base font-bold text-amber-950">进入下一回合</Text>
            </Button>
          </View>
        ) : null}

        {stage === 'victory' ? (
          <View className="flex flex-col items-center pt-3">
            <Text className="text-xs font-semibold text-teal-300">四回合全部通关</Text>
            <View className="soda-hero mt-4 w-3/5 overflow-hidden rounded-2xl">
              <Image className="block h-full w-full" src={SODA_CRATE_OPEN} mode="aspectFill" />
            </View>
            <Text className="soda-result-title mt-4 block text-3xl font-black">通关成功</Text>
            <View className="mt-4 flex w-full flex-row gap-3">
              <View className="soda-stat-card flex flex-1 flex-col items-center justify-center rounded-2xl px-3 py-3">
                <Text className="text-xs text-slate-400">总用时</Text>
                <Text className="mt-1 block text-2xl font-black text-white">{formatTime(totalSeconds)}</Text>
              </View>
              <View className="soda-stat-card flex flex-1 flex-col items-center justify-center rounded-2xl px-3 py-3">
                <Text className="text-xs text-slate-400">总尝试</Text>
                <Text className="mt-1 block text-2xl font-black text-amber-300">{`${totalAttempts}`}</Text>
              </View>
            </View>
            <View className="mt-3 flex w-full flex-col gap-2">
              {roundStats.map((stat, index) => (
                <View
                  key={`stat-${index}`}
                  className="soda-stat-row flex shrink-0 flex-row items-center justify-between rounded-xl px-3 py-2"
                >
                  <Text className="text-sm font-semibold text-white">{`第 ${index + 1} 回合 · ${stat.size} 罐`}</Text>
                  <Text className="text-xs text-slate-300">{`${stat.attempts} 次尝试 · ${formatTime(stat.seconds)}`}</Text>
                </View>
              ))}
            </View>
            <Button className="soda-primary-btn mt-5 h-12 w-full rounded-full" onClick={startChallenge}>
              <Text className="text-base font-bold text-amber-950">再来一局</Text>
            </Button>
          </View>
        ) : null}

        <View className="mt-8 flex flex-col">
          <Text className="block text-base font-bold text-white">玩法说明</Text>
          <View className="mt-3 flex flex-col gap-3">
            <View className="flex flex-row items-start gap-3">
              <View className="soda-step-badge flex shrink-0 flex-row items-center justify-center">
                <Text className="text-xs font-black text-amber-950">1</Text>
              </View>
              <Text className="block flex-1 text-sm leading-6 text-slate-300">
                每回合从六种口味里随机封存 3 到 6 罐不重复的汽水，顺序藏在神秘箱里。
              </Text>
            </View>
            <View className="flex flex-row items-start gap-3">
              <View className="soda-step-badge flex shrink-0 flex-row items-center justify-center">
                <Text className="text-xs font-black text-amber-950">2</Text>
              </View>
              <Text className="block flex-1 text-sm leading-6 text-slate-300">
                点击右侧汽水罐按顺序放上立柱，点立柱上的罐子可以取回，排满后点「确认堆叠」。
              </Text>
            </View>
            <View className="flex flex-row items-start gap-3">
              <View className="soda-step-badge flex shrink-0 flex-row items-center justify-center">
                <Text className="text-xs font-black text-amber-950">3</Text>
              </View>
              <Text className="block flex-1 text-sm leading-6 text-slate-300">
                每次确认只告诉你「几个位置正确」，不会说哪几个；猜中全部位置就能开箱。
              </Text>
            </View>
          </View>

          <Text className="mt-6 block text-sm font-semibold text-white">六色汽水罐</Text>
          <View className="soda-flavor-grid mt-3">
            {SODA_FLAVORS.map((flavor) => (
              <View key={flavor.id} className="soda-flavor-card flex flex-col items-center rounded-xl p-2">
                <View className="soda-flavor-thumb h-16 w-full overflow-hidden rounded-lg">
                  <Image className="block h-full w-full" src={flavor.src} mode="aspectFit" />
                </View>
                <Text className="mt-1 block text-xs text-slate-300">{flavor.name}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>
    </View>
  )
}
