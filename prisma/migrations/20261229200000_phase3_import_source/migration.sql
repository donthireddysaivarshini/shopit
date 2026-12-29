-- The uploaded spreadsheet waits here between preview and import, and is emptied afterwards.
ALTER TABLE "CsvImportJob" ADD COLUMN "source" TEXT;
