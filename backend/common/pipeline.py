"""Starting the asynchronous processing pipeline. The API depends only on `PipelineStarter`."""
from __future__ import annotations

import json
from abc import ABC, abstractmethod
from typing import Any, Optional


class PipelineStarter(ABC):
    @abstractmethod
    def start(self, video_id: str) -> str:
        """Begin processing and return an execution identifier."""


class StepFunctionsStarter(PipelineStarter):
    def __init__(self, state_machine_arn: str, client: Any = None, region: Optional[str] = None):
        self.state_machine_arn = state_machine_arn
        if client is None:
            import boto3

            client = boto3.client("stepfunctions", region_name=region)
        self._sfn = client

    def start(self, video_id: str) -> str:
        # Execution name = video id, so a repeated start can never run the pipeline twice.
        resp = self._sfn.start_execution(
            stateMachineArn=self.state_machine_arn,
            name=video_id,
            input=json.dumps({"videoId": video_id}),
        )
        return resp["executionArn"]
