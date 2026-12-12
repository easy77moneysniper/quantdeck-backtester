from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Literal

import pandas as pd


@dataclass(frozen=True)
class ParameterSpec:
    """Declarative strategy parameter specification exposed to the UI."""

    name: str
    label: str
    type: Literal["int", "float", "select"]
    default: int | float | str
    description: str = ""
    min: int | float | None = None
    max: int | float | None = None
    step: int | float | None = None
    options: list[str] | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "name": self.name,
            "label": self.label,
            "type": self.type,
            "default": self.default,
            "description": self.description,
        }
        if self.min is not None:
            payload["min"] = self.min
        if self.max is not None:
            payload["max"] = self.max
        if self.step is not None:
            payload["step"] = self.step
        if self.options is not None:
            payload["options"] = list(self.options)
        return payload


@dataclass
class IndicatorOutput:
    """Named indicator time series returned for charting overlays or oscillator panes."""

    id: str
    label: str
    pane: Literal["price", "oscillator"]
    color: str
    series: pd.Series
    reference_lines: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class StrategyResult:
    """Output of a strategy's causal signal generation pass."""

    target_positions: pd.Series  # int values in {0, 1} computed strictly from data <= t
    indicators: list[IndicatorOutput] = field(default_factory=list)


class BaseStrategy(ABC):
    """Abstract base class for parameterized quantitative trading strategies."""

    id: str = ""
    name: str = ""
    description: str = ""
    category: str = ""
    parameters: list[ParameterSpec] = []

    def validate_parameters(self, raw_params: dict[str, Any] | None = None) -> dict[str, Any]:
        params = dict(raw_params or {})
        validated: dict[str, Any] = {}

        for spec in self.parameters:
            value = params.get(spec.name, spec.default)
            if spec.type == "int":
                if isinstance(value, bool):
                    raise ValueError(f"Parameter '{spec.name}' must be an integer.")
                try:
                    cast_val = int(value)
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"Parameter '{spec.name}' must be an integer.") from exc
                if spec.min is not None and cast_val < spec.min:
                    raise ValueError(f"Parameter '{spec.name}' must be >= {spec.min} (got {cast_val}).")
                if spec.max is not None and cast_val > spec.max:
                    raise ValueError(f"Parameter '{spec.name}' must be <= {spec.max} (got {cast_val}).")
                validated[spec.name] = cast_val

            elif spec.type == "float":
                if isinstance(value, bool):
                    raise ValueError(f"Parameter '{spec.name}' must be a number.")
                try:
                    cast_val = float(value)
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"Parameter '{spec.name}' must be a number.") from exc
                if spec.min is not None and cast_val < spec.min:
                    raise ValueError(f"Parameter '{spec.name}' must be >= {spec.min} (got {cast_val}).")
                if spec.max is not None and cast_val > spec.max:
                    raise ValueError(f"Parameter '{spec.name}' must be <= {spec.max} (got {cast_val}).")
                validated[spec.name] = cast_val

            elif spec.type == "select":
                cast_val = str(value).strip()
                if spec.options and cast_val not in spec.options:
                    raise ValueError(
                        f"Parameter '{spec.name}' must be one of {spec.options} (got '{cast_val}')."
                    )
                validated[spec.name] = cast_val

        self._validate_cross_constraints(validated)
        return validated

    def _validate_cross_constraints(self, params: dict[str, Any]) -> None:
        """Override in subclasses to enforce multi-parameter invariants."""

    @abstractmethod
    def generate_signals(self, df: pd.DataFrame, params: dict[str, Any]) -> StrategyResult:
        """
        Compute strictly causal target positions (`0` = flat, `1` = long) on each bar `t`
        using ONLY market data available up to and including bar `t`.
        """

    def schema_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "category": self.category,
            "parameters": [p.to_dict() for p in self.parameters],
        }
