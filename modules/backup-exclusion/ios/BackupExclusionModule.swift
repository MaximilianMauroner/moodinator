import Foundation
import ExpoModulesCore

public class BackupExclusionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackupExclusion")

    // Unlike Expo legacy moveAsync, FileManager refuses an existing destination.
    // Both paths are inside the same excluded Documents folder.
    AsyncFunction("moveWithoutReplacing") { (source: URL, destination: URL) in
      try FileManager.default.moveItem(at: source, to: destination)
    }

    // On a folder, this covers everything inside it, including files added later.
    AsyncFunction("excludeFromBackup") { (url: URL) in
      var target = url
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try target.setResourceValues(values)
    }
  }
}
