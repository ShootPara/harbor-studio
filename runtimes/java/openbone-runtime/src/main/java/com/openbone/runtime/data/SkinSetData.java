package com.openbone.runtime.data;

import java.util.ArrayList;
import java.util.List;

/** Skins shown together as one (runtime spec §8.1 "Skin sets"): a later skin's attachment wins on the same slot and name. */
public class SkinSetData {
  public String id, name;
  /** Skin ids, in order. */
  public List<String> skins = new ArrayList<>();
}
