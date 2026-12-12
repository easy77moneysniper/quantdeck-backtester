from __future__ import annotations

from engine.strategies.base import BaseStrategy, IndicatorOutput, ParameterSpec, StrategyResult
from engine.strategies.dual_ma import DualMovingAverageStrategy
from engine.strategies.rsi_reversion import RSIMeanReversionStrategy

STRATEGY_REGISTRY: dict[str, BaseStrategy] = {
    DualMovingAverageStrategy.id: DualMovingAverageStrategy(),
    RSIMeanReversionStrategy.id: RSIMeanReversionStrategy(),
}


def get_strategy(strategy_id: str) -> BaseStrategy:
    strategy = STRATEGY_REGISTRY.get(strategy_id)
    if strategy is None:
        available = ", ".join(sorted(STRATEGY_REGISTRY.keys()))
        raise KeyError(f"Unknown strategy '{strategy_id}'. Available strategies: {available}")
    return strategy


def list_strategies() -> list[BaseStrategy]:
    return list(STRATEGY_REGISTRY.values())


__all__ = [
    "BaseStrategy",
    "DualMovingAverageStrategy",
    "IndicatorOutput",
    "ParameterSpec",
    "RSIMeanReversionStrategy",
    "STRATEGY_REGISTRY",
    "StrategyResult",
    "get_strategy",
    "list_strategies",
]
