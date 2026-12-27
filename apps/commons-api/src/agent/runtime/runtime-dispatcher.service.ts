import { LOADED_AGENT } from '../loaded-agent';
import { Injectable } from '@nestjs/common';
import { Observable, Subscription } from 'rxjs';
import { AgentService } from '../agent.service';
import {
  ExternalRuntimeService,
  type RuntimeRunInput,
} from './external-runtime.service';
import { normalizeRuntimeType } from './runtime.types';

@Injectable()
export class RuntimeDispatcherService {
  constructor(
    private readonly native: AgentService,
    private readonly external: ExternalRuntimeService,
  ) {}

  runAgent(props: RuntimeRunInput & Record<string, any>): Observable<any> {
    return new Observable((subscriber) => {
      let delegated: Subscription | undefined;
      let closed = false;
      void this.native
        .getAgent({ agentId: props.agentId })
        .then(async (agent) => {
          if (closed) return;
          const runtimeType = normalizeRuntimeType(agent.runtimeType);
          // External runtimes have no mid-run input channel. Reject steering
          // instead of acknowledging a prompt that the runtime cannot see.
          // A native run opens steering again before its first step, so there is
          // no need to wait for the shared copy to be written here.
          if (runtimeType === 'native')
            void Promise.resolve(props.openSteering?.()).catch(() => undefined);
          else await props.closeSteering?.();
          const stream =
            runtimeType === 'native'
              ? this.native.runAgent({ ...props, [LOADED_AGENT]: agent } as any)
              : this.external.runAgent(props);
          delegated = stream.subscribe({
            next: (event) => subscriber.next(event),
            error: (error) => subscriber.error(error),
            complete: () => subscriber.complete(),
          });
        })
        .catch((error) => subscriber.error(error));
      return () => {
        closed = true;
        delegated?.unsubscribe();
      };
    });
  }
}
