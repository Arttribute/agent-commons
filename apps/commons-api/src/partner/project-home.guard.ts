import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '~/modules/database';
import type { ProjectRequest } from './runtime.controller';

/**
 * Files stay where they were first put. A project that has moved to another
 * workspace still finds them under the workspace it started in.
 */
@Injectable()
export class ProjectHomeGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}

  async canActivate(ctx: ExecutionContext) {
    const { principal } = ctx.switchToHttp().getRequest<ProjectRequest>();
    if (principal?.authMethod === 'gateway' && principal.projectId) {
      const [home] = await this.db.execute(sql`
        select files_workspace_id as id from app_owner where project_id = ${principal.projectId}`);
      if (home) principal.filesWorkspaceId = String(home.id);
    }
    return true;
  }
}
