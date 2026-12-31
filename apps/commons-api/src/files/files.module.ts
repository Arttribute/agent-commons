import { MEETING_FILES } from '~/mcp/meeting-document';
import { Module } from '@nestjs/common';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import {
  LibraryController,
  SharedArtifactController,
} from './library.controller';
import { LibraryService } from './library.service';
import { PinataModule } from '~/pinata/pinata.module';
import { CodeProjectModule } from '~/code-project';

@Module({
  imports: [PinataModule, CodeProjectModule],
  controllers: [FilesController, LibraryController, SharedArtifactController],
  providers: [FilesService, LibraryService, { provide: MEETING_FILES, useExisting: FilesService }],
  exports: [FilesService, LibraryService, MEETING_FILES],
})
export class FilesModule {}
