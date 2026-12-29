import { TopBar } from "@/components/TopBar";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Camera, ImagePlus, Upload, Loader2 } from "lucide-react";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import { useParams, useLocation } from "wouter";
import { useAddInventoryForm } from "@/hooks/useAddInventoryForm";
import { CategoryItemTypeSelector } from "@/components/CategoryItemTypeSelector";
import { FormProgressIndicator } from "@/components/FormProgressIndicator";
import { CollapsibleFormSection } from "@/components/CollapsibleFormSection";
import { DynamicFieldRenderer } from "@/components/DynamicFieldRenderer";
import { FieldWithCustomInput } from "@/components/FieldWithCustomInput";
import type { CollectibleCategory, FieldDefinition } from "@/lib/formFieldDefinitions";
import { getLayoutConfig, getGridColumnsClass, getColSpanClass } from "@/lib/layoutConfigs/layoutTypes";
import { ITEM_TYPE_LAYOUTS } from "@/lib/layoutConfigs/itemTypeLayouts";

const TRADEBILIA_LOGO_URL = "https://assets.tradebilia.com/tradebilia_final_transparent_8a1981e6.svg";

// Map display names to enum values
const conditionDisplayToEnum: Record<string, string> = {
  'Mint': 'mint',
  'Near Mint': 'near_mint',
  'Excellent': 'excellent',
  'Very Good': 'very_good',
  'Good': 'good',
  'Fair': 'fair',
  'Poor': 'poor',
};

type UploadedImage = {
  name: string;
  type: string;
  contentBase64: string;
  previewUrl: string;
  imageUrl?: string;
};

// Read files as base64
const readFiles = async (fileList: FileList | null): Promise<UploadedImage[]> => {
  if (!fileList) return [];
  const files = Array.from(fileList);
  return Promise.all(
    files.map(
      file =>
        new Promise<UploadedImage>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const base64 = reader.result as string;
            resolve({
              name: file.name,
              type: file.type,
              contentBase64: base64.split(",")[1],
              previewUrl: base64,
            });
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        })
    )
  );
};

export default function AddInventory() {
  const { isAuthenticated, user } = useAuth();
  const [photos, setPhotos] = useState<UploadedImage[]>([]);
  const [primaryPhotoIndex, setPrimaryPhotoIndex] = useState<number>(0);
  const params = useParams<{ listingId?: string }>();
  const [, navigate] = useLocation();
  const isEditMode = !!params.listingId;
  const isDraftMode = params.listingId?.startsWith('draft-');
  const parsedDraftId = isDraftMode ? Number.parseInt(params.listingId!.replace('draft-', ''), 10) : null;
  const draftId = parsedDraftId && parsedDraftId > 0 ? parsedDraftId : null;

  // Always scroll to top when the page loads (both add and edit mode)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const {
    formData,
    setFormData,
    setCategory,
    setItemType,
    updateField,
    updateOtherField,
    validateForm,
    getRequiredFieldsCount,
    getCompletedRequiredFieldsCount,
    shouldShowField,
    currentFields,
    getItemDetails,
    errors,
  } = useAddInventoryForm(photos);

  const utils = trpc.useUtils();
  const createListingMutation = trpc.market.createListing.useMutation();
  const saveDraftMutation = trpc.market.saveDraft.useMutation();
  const getListingDetailQuery = trpc.market.listingDetail.useQuery(
    { listingId: params.listingId && !isDraftMode ? parseInt(params.listingId) : 0 },
    { 
      enabled: isEditMode && !isDraftMode,
      staleTime: 0, // Always fetch fresh data in edit mode
      gcTime: 0, // Don't cache the data
    }
  );
  
  const updateListingMutation = trpc.market.updateListing.useMutation({
    onSuccess: async () => {
      // Invalidate and refetch the listing detail cache
      await utils.market.listingDetail.invalidate();
      // Refetch to get fresh data
      await getListingDetailQuery.refetch();
      // Clear local photos state to force reload from server
      setPhotos([]);
    },
  });
  const getDraftByIdQuery = trpc.market.getDraftById.useQuery(
    { draftId: draftId ?? 1 },
    { enabled: isDraftMode && draftId !== null }
  );

  const updateDraftMutation = trpc.market.updateDraft.useMutation();
  const publishDraftMutation = trpc.market.publishDraft.useMutation();

  // Load existing draft data when in draft edit mode
  useEffect(() => {
    if (isDraftMode && getDraftByIdQuery.data) {
      const draft = getDraftByIdQuery.data;
      const savedCategoryFields = draft.categoryFields && typeof draft.categoryFields === "object"
        ? draft.categoryFields as Record<string, unknown>
        : {};
      const savedItemType = String(savedCategoryFields.itemType || "");

      // Apply the draft in one state update. Calling setCategory/setItemType and
      // then individual updateField calls caused React updates to race and also
      // could not restore the category-specific fields after navigation.
      setFormData((previous) => ({
        ...previous,
        category: (draft.category || "") as CollectibleCategory,
        itemType: savedItemType,
        listingTitle: draft.title || "",
        tradeValue: String(draft.estimatedValue ?? ""),
        description: draft.additionalNotes || "",
        condition: String(savedCategoryFields.condition || ""),
        gradingCompany: draft.graderCompany || "",
        certificationNumber: draft.certificationNumber || "",
        grade: draft.grade || "ungraded",
        ...Object.fromEntries(Object.entries(savedCategoryFields).map(([key, value]) => [key, String(value ?? "")]))
      }));

      // Load existing photos
      if (draft.photos && draft.photos.length > 0) {
        const existingPhotos: UploadedImage[] = draft.photos.map(photo => ({
          name: photo.altText || "photo",
          type: "image/jpeg",
          contentBase64: "",
          previewUrl: photo.imageUrl,
          imageUrl: photo.imageUrl,
        }));
        setPhotos(existingPhotos);
      }
    }
  }, [isDraftMode, getDraftByIdQuery.data]);

  // Force refetch when entering edit mode
  useEffect(() => {
    if (isEditMode && !isDraftMode && !getListingDetailQuery.isLoading) {
      getListingDetailQuery.refetch();
    }
  }, [isEditMode, isDraftMode]);

  // Load existing listing data when in edit mode
  useEffect(() => {
    if (isEditMode && !isDraftMode && getListingDetailQuery.data?.listing) {
      const listing = getListingDetailQuery.data.listing;
      console.log('[DEBUG] Edit mode - listing loaded:', { category: listing.category, itemType: (listing as any).itemType, itemDetails: listing.itemDetails });
      if (listing.category) {
        // In edit mode, just set category and itemType without resetting form data
        // The form data will be loaded in the next useEffect
        setFormData((prev) => {
          console.log('[DEBUG] Setting category and itemType');
          return {
            ...prev,
            category: listing.category as CollectibleCategory,
            itemType: (listing as any).itemType || '',
          };
        });
      }
    }
  }, [isEditMode, isDraftMode, getListingDetailQuery.data]);

  // Separate effect to load fields after category and itemType are set
  useEffect(() => {
    if (isEditMode && !isDraftMode && getListingDetailQuery.data?.listing && formData.category) {
      const listing = getListingDetailQuery.data.listing;
      
      // Batch all field updates into a single setFormData call
      const updates: Record<string, any> = {
        listingTitle: listing.title,
        tradeValue: String(listing.estimatedValue || ""),
        description: listing.description,
        condition: listing.condition || "",
        grade: listing.grade || "",
        certificationCompany: listing.certificationCompany || "",
        gradingCompany: listing.certificationCompany || "",
        certificationNumber: (listing.itemDetails?.certificationNumber) || "",
        shipping: (listing.itemDetails?.shipping) || "",
        isGraded: listing.certificationCompany ? "yes" : "no",
      };

      // Load item details (skip fields we've already loaded)
      if (listing.itemDetails && typeof listing.itemDetails === "object") {
        console.log('[DEBUG] itemDetails found, loading fields:', Object.keys(listing.itemDetails));
        Object.entries(listing.itemDetails).forEach(([key, value]) => {
          // Skip fields that are already loaded separately at the top level
          // Note: "title" in itemDetails is a category-specific field (e.g., movie title, comic title)
          // and should NOT be skipped — it maps to the form's title field for that category
          if (key !== "estimatedValue" && key !== "shipping") {
            console.log('[DEBUG] updateField:', key, '=', value);
            // Handle signatures as an array
            if (key === 'signatures' && typeof value === 'string') {
              updates[key] = value.split(',').map(s => s.trim());
            } else {
              updates[key] = String(value || "");
            }
          }
        });
      } else {
        console.log('[DEBUG] No itemDetails found or not an object');
      }
      
      // Apply all updates at once
      setFormData((prev) => ({
        ...prev,
        ...updates,
      }));

      // Load existing photos - ALWAYS update, even if empty
      if (listing.photos && listing.photos.length > 0) {
        const existingPhotos: UploadedImage[] = listing.photos.map(photo => ({
          name: photo.altText || "photo",
          type: "image/jpeg",
          contentBase64: "",
          previewUrl: photo.imageUrl,
        }));
        setPhotos(existingPhotos);
      } else {
        // If listing has no photos, clear the photos state
        setPhotos([]);
      }
    }
  }, [isEditMode, isDraftMode, getListingDetailQuery.data, formData.category, formData.itemType, setPhotos]);

  const handlePhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const nextPhotos = await readFiles(event.target.files);
    setPhotos([...photos, ...nextPhotos]);
  };

  const handleDeletePhoto = (indexToDelete: number) => {
    const updatedPhotos = photos.filter((_, index) => index !== indexToDelete);
    setPhotos(updatedPhotos);
    // If the deleted photo was the primary, reset to first photo or 0
    if (primaryPhotoIndex === indexToDelete) {
      setPrimaryPhotoIndex(0);
    } else if (primaryPhotoIndex > indexToDelete) {
      setPrimaryPhotoIndex(primaryPhotoIndex - 1);
    }
  };

  const handleCategoryChange = (category: CollectibleCategory) => {
    // Reset all form data when category changes
    setPhotos([]);
    setPrimaryPhotoIndex(0);
    setCategory(category);
  };

  const handleSaveDraft = async () => {
    try {
      if (!formData.category) {
        toast.error("Please select a category before saving.");
        return;
      }
      
      // Use the actual grade value from the form
      const gradeValue = formData.grade || "ungraded";
      
      const draftPhotos = photos
        .map((photo): { name: string; type: string; contentBase64?: string; imageUrl?: string } | null => photo.contentBase64
          ? { name: photo.name || "", type: photo.type || "", contentBase64: photo.contentBase64 }
          : photo.imageUrl
            ? { name: photo.name || "", type: photo.type || "", imageUrl: photo.imageUrl }
            : null)
        .filter((photo): photo is { name: string; type: string; contentBase64?: string; imageUrl?: string } => Boolean(photo));
      
      const draftData = {
        title: formData.listingTitle || "",
        category: formData.category,
        grade: gradeValue,
        graderCompany: formData.gradingCompany || "Raw",
        certificationNumber: formData.certificationNumber || "",
        estimatedValue: formData.tradeValue ? parseFloat(formData.tradeValue) : 0,
        categoryFields: {
          ...getItemDetails(),
          itemType: String(formData.itemType || ""),
          condition: String(formData.condition || ""),
        },
        additionalNotes: formData.description || "",
        sourceDraftId: isDraftMode ? draftId ?? undefined : undefined,
        photos: draftPhotos,
      };
      
      console.log('Saving draft with data:', draftData);
      
      const savedDraft = await saveDraftMutation.mutateAsync(draftData);
      toast.success(isDraftMode ? `New draft created (Ref #${savedDraft.draftId}).` : "Inventory draft saved.");
      if (isDraftMode) navigate("/inventory");
      // Reset form after successful save
      // You might want to navigate back or clear the form
    } catch (error) {
      console.error("Error saving draft:", error);
      const errorMessage = error instanceof Error ? error.message : "Failed to save draft. Please try again.";
      toast.error(errorMessage);
    }
  };

  const submitListing = async (event: FormEvent<HTMLFormElement>) => {
    console.log('submitListing called with event:', event);
    event.preventDefault();
    const action = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value || "submit";

    try {
      // Validate required fields
      console.log('Validating form...');
      const isValid = validateForm({ allowMissingEdition: Boolean(isDraftMode && action === 'update') });
      console.log('Form validation result:', isValid);
      if (!isValid) {
        console.log('Form validation failed');
        toast.error("Please fill in all required fields.");
        
        // Scroll to the first field with an error
        const firstErrorField = document.querySelector('[data-error="true"]');
        if (firstErrorField) {
          firstErrorField.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }

      // Photos are optional for testing
      // Removed photo validation to test database insert

      // Reorder photos so the selected primary image is first
      const reorderedPhotos = photos.map(({ previewUrl, ...photo }) => photo);
      if (reorderedPhotos.length > 0 && primaryPhotoIndex > 0) {
        const [primaryPhoto] = reorderedPhotos.splice(primaryPhotoIndex, 1);
        reorderedPhotos.unshift(primaryPhoto);
      }

      console.log('isEditMode:', isEditMode, 'isDraftMode:', isDraftMode, 'params.listingId:', params.listingId);
      console.log('formData.category:', formData.category);
      console.log('formData:', formData);
      
      if (isDraftMode && draftId) {
        // Update draft
        // Existing draft photos are represented by stored URLs. Do not send
        // their empty contentBase64 placeholders: the upload field is only
        // valid for newly selected files.
        const draftPhotos = reorderedPhotos
          .map((photo): { name: string; type: string; contentBase64?: string; imageUrl?: string } => photo.contentBase64
            ? {
                name: photo.name || "",
                type: photo.type || "",
                contentBase64: photo.contentBase64,
              }
            : {
                name: photo.name || "",
                type: photo.type || "",
                ...(photo.imageUrl ? { imageUrl: photo.imageUrl } : {}),
              })
          .filter((photo) => Boolean(photo.contentBase64 || photo.imageUrl));
        if (formData.category) {
          const conditionField = currentFields.find(f => f.name === 'condition');
          const condition = conditionField && !shouldShowField(conditionField) ? "mint" : (formData.condition || "mint");
          const itemDetails = getItemDetails();
          const commonDraftData = {
            draftId,
            title: formData.listingTitle,
            category: formData.category,
            itemType: String(formData.itemType || ""),
            condition,
            description: formData.description,
            estimatedValue: formData.tradeValue ? parseFloat(formData.tradeValue) : 0,
            itemDetails,
            certificationCompany: formData.gradingCompany && formData.gradingCompany !== "Raw" ? formData.gradingCompany : undefined,
            certificationNumber: formData.certificationNumber || undefined,
            grade: formData.grade && formData.grade !== "ungraded" ? String(formData.grade) : "ungraded",
            photos: draftPhotos,
          };

          if (action === "update") {
            await updateDraftMutation.mutateAsync({
            draftId: draftId,
            title: formData.listingTitle,
            category: formData.category,
            condition,
            description: formData.description,
            grade: formData.grade,
            graderCompany: formData.gradingCompany,
            certificationNumber: formData.certificationNumber,
            estimatedValue: formData.tradeValue ? parseFloat(formData.tradeValue) : 0,
            categoryFields: {
              ...getItemDetails(),
              itemType: String(formData.itemType || ""),
              condition: String(formData.condition || ""),
            },
            photos: draftPhotos,
            });
            toast.success("Existing draft updated successfully!");
          } else {
            await publishDraftMutation.mutateAsync(commonDraftData);
            toast.success("Collectible submitted successfully!");
          }
          navigate("/inventory");
        } else {
          toast.error("Please select a category before updating.");
          return;
        }
      } else if (isEditMode && params.listingId && !isDraftMode) {
        // When editing, send ALL photos (existing ones have imageUrl as the source)
        // reorderedPhotos had previewUrl stripped — look it up from the original photos array by matching contentBase64/name
        const allPhotos = reorderedPhotos.map((p) => {
          // Find the original photo entry to get previewUrl (imageUrl for existing photos)
          const original = photos.find(orig =>
            orig.name === p.name &&
            orig.type === p.type &&
            (orig.contentBase64 === p.contentBase64 || (!orig.contentBase64 && !p.contentBase64))
          );
          return {
            name: p.name,
            type: p.type,
            contentBase64: p.contentBase64 || undefined,
            imageUrl: !p.contentBase64 ? (original?.previewUrl ?? undefined) : undefined,
          };
        });

        if (formData.category) {
          // Only include condition if it should be shown (not hidden by isGraded = Yes)
          const conditionField = currentFields.find(f => f.name === 'condition');
          const shouldIncludeCondition = conditionField ? shouldShowField(conditionField) : true;
          
          await updateListingMutation.mutateAsync({
            listingId: parseInt(params.listingId),
            title: formData.listingTitle,
            category: formData.category,
            itemType: String(formData.itemType || ""),
            condition: shouldIncludeCondition ? (formData.condition || "mint") : "mint", // Always provide a valid condition
            description: formData.description,
            estimatedValue: formData.tradeValue ? parseFloat(formData.tradeValue) : 0,
            photos: allPhotos,
            itemDetails: getItemDetails(),
            certificationCompany: formData.gradingCompany && formData.gradingCompany !== 'Raw' ? formData.gradingCompany : undefined,
            certificationNumber: formData.certificationNumber || undefined,
            grade: formData.grade && formData.grade !== 'ungraded' ? formData.grade : 'ungraded',
          });
          toast.success("Listing updated successfully!");
          // Wait a moment for cache to settle, then navigate
          setTimeout(() => navigate("/inventory"), 500);
        } else {
          toast.error("Please select a category before updating.");
          return;
        }
      } else if (formData.category) {
        console.log('Creating listing with data:', {
          title: formData.listingTitle,
          category: formData.category,
          itemType: formData.itemType,
          condition: formData.condition,
          description: formData.description,
          estimatedValue: formData.tradeValue,
          photosCount: reorderedPhotos.length,
        });
        console.log('createListingMutation object:', createListingMutation);
        console.log('About to call createListingMutation.mutateAsync...');
        console.log('formData.condition value:', formData.condition);
        console.log('formData.condition type:', typeof formData.condition);
        // Convert condition display name to enum value
        const conditionEnum = formData.condition || "mint"; // formData.condition is already an enum value
        
        // Only include condition if it should be shown (not hidden by isGraded = Yes)
        const conditionField = currentFields.find(f => f.name === 'condition');
        const shouldIncludeCondition = conditionField ? shouldShowField(conditionField) : true;
        
        await createListingMutation.mutateAsync({
          title: formData.listingTitle,
          category: formData.category,
          itemType: formData.itemType,
          condition: shouldIncludeCondition ? conditionEnum : 'mint', // Always provide a valid condition
          description: formData.description,
          estimatedValue: formData.tradeValue ? parseFloat(formData.tradeValue) : 0,
          photos: reorderedPhotos,
          itemDetails: getItemDetails(),
          certificationCompany: formData.gradingCompany && formData.gradingCompany !== "Raw" ? formData.gradingCompany : undefined,
          certificationNumber: formData.certificationNumber || undefined,
          grade: formData.grade && formData.grade !== "ungraded" ? formData.grade : 'ungraded', // Always provide a valid grade
        });
        console.log('Listing created successfully!');
        console.log('Mutation response received, navigating to inventory...');
        toast.success("Listing created successfully!");
        navigate("/inventory");
      } else {
        toast.error("Please select a category before submitting.");
        return;
      }
    } catch (error) {
      console.error("Error submitting listing:", error);
      console.error("Error type:", error instanceof Error ? error.constructor.name : typeof error);
      console.error("Error stack:", error instanceof Error ? error.stack : 'N/A');
      const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred. Please try again.";
      console.error('Error message:', errorMessage);
      console.error('Full error object:', JSON.stringify(error, null, 2));
      toast.error(`Failed to submit listing: ${errorMessage}`);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top,#1c2468_0%,#0b0a22_65%)] px-6 text-white">
        <div className="w-full max-w-3xl rounded-[2rem] border border-white/10 bg-black/25 p-8 text-center backdrop-blur-md">
          <img src={TRADEBILIA_LOGO_URL} alt="Tradebilia" className="mx-auto w-full max-w-xl" />
          <h1 className="mt-8 text-4xl font-semibold">Sign in to add inventory.</h1>
          <p className="mt-4 text-base leading-8 text-white/72">
            Tradebilia keeps browsing public, while inventory creation, Trade Proposals, and member messaging remain available only to signed-in subscribers.
          </p>
          <Button className="mt-8 rounded-full px-6" onClick={() => (window.location.href = getLoginUrl())}>
            Subscriber Sign In
          </Button>
        </div>
      </div>
    );
  }

  const requiredFieldsCount = getRequiredFieldsCount();
  const filledRequiredFieldsCount = getCompletedRequiredFieldsCount();
  const allFields = currentFields;

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,#1c2468_0%,#0b0a22_65%)] text-white">
      <TopBar logoUrl={TRADEBILIA_LOGO_URL} searchPlaceholder="Search..." />

      <section className="relative z-0 w-screen -mx-[calc((100vw-100%)/2)] overflow-hidden text-white" style={{
        backgroundImage: 'url(/manus-storage/Background3_30307310.png)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat'
      }}>
        <div className="container relative flex h-64 items-center justify-center py-0 sm:h-72 sm:py-0 lg:h-80 lg:py-0">
          <div className="flex w-full max-w-4xl items-center justify-center overflow-visible">
            <img src="/manus-storage/Add_To_Your_Inventory(1)_6696e75d.svg" alt="Add To Your Inventory" className="mobile-hero-title-reference h-auto w-[140%] max-w-none sm:w-[130%] lg:w-[140%]" />
          </div>
        </div>
      </section>

      <div className="container mx-auto max-w-7xl px-4 py-12 relative">
        <div className="grid grid-cols-1 lg:grid-cols-1 gap-20 lg:pl-32">
          {/* Left column: Form */}
          <form id="add-inventory-form" onSubmit={submitListing} className="lg:max-w-3xl space-y-6">
            {/* Progress Indicator */}
            <FormProgressIndicator completedRequiredFields={filledRequiredFieldsCount} totalRequiredFields={requiredFieldsCount} />

            {/* Category & Item Type Selection */}
            <CategoryItemTypeSelector
              key={`category-selector-${formData.category}-${formData.itemType}`}
              selectedCategory={formData.category}
              selectedItemType={formData.itemType}
              onCategoryChange={handleCategoryChange}
              onItemTypeChange={setItemType}
            />

            {/* Required Fields Section */}
            <CollapsibleFormSection title="2. Required Fields *" defaultExpanded={true} fieldCount={allFields.filter((f: FieldDefinition) => f.requirement === "required").length}>
              <div className="space-y-6 w-full">
                {(() => {
                  const layoutKey = `${formData.category}_${formData.itemType}`;
                  const layoutConfig = getLayoutConfig(layoutKey);
                  const requiredColumns = layoutConfig?.sections?.required?.columns || 2;
                  const fieldLayout = layoutConfig?.sections?.required?.fieldLayout || {};
                  const gap = layoutConfig?.spacing?.gap || 'gap-6';
                  
                  return (
                    <div className={`grid ${getGridColumnsClass(requiredColumns)} ${gap} w-full`}>
                      {allFields
                        .filter((f: FieldDefinition) => (f.requirement === "required" || f.requirement === "conditional") && shouldShowField(f))
                        .sort((a, b) => {
                          const posA = fieldLayout[a.name]?.position || 999;
                          const posB = fieldLayout[b.name]?.position || 999;
                          return posA - posB;
                        })
                        .map((field: FieldDefinition) => {
                          const fieldConfig = fieldLayout[field.name];
                          const colSpan = fieldConfig?.colSpan || 'half';
                          const colSpanClass = getColSpanClass(colSpan, requiredColumns);
                          const fieldValue = formData[field.name as keyof typeof formData];
                          const isCoinGrade = field.name === 'grade' && formData.category === 'coins';
                          const isPcgsCoinGrade = isCoinGrade
                            && String(formData.gradingCompany || '').trim().toUpperCase() === 'PCGS';
                          const renderedField = isCoinGrade
                            ? {
                                ...field,
                                inputType: 'text' as const,
                                maxLength: 8,
                                notes: isPcgsCoinGrade ? 'Enter a PCGS label such as MS65 or MS65+' : field.notes,
                              }
                            : field;
                          
                          return (
                            <div key={field.name} className={`${colSpanClass} w-full`} data-error={!!errors[field.name]}>
                              <FieldWithCustomInput
                                field={renderedField}
                                value={formData[field.name as keyof typeof formData] || ""}
                                onChange={(value) => updateField(field.name, value)}
                                onOtherChange={(value) => updateOtherField(field.name, value)}
                                formData={formData}
                                error={errors[field.name]}
                              />
                            </div>
                          );
                        })
                      }
                    </div>
                  );
                })()}
              </div>
            </CollapsibleFormSection>



            {/* Recommended Fields Section */}
            <CollapsibleFormSection title="3. Recommended Fields" defaultExpanded={true} fieldCount={allFields.filter((f: FieldDefinition) => f.requirement === "recommended").length}>
              <div className="space-y-6 w-full">
                {(() => {
                  const layoutKey = `${formData.category}_${formData.itemType}`;
                  const layoutConfig = getLayoutConfig(layoutKey);
                  const recommendedColumns = layoutConfig?.sections?.recommended?.columns || 2;
                  const fieldLayout = layoutConfig?.sections?.recommended?.fieldLayout || {};
                  const gap = layoutConfig?.spacing?.gap || 'gap-6';
                  
                  return (
                    <div className={`grid ${getGridColumnsClass(recommendedColumns)} ${gap} w-full`}>
                      {allFields
                        .filter((f: FieldDefinition) => f.requirement === "recommended" && shouldShowField(f) && f.name !== 'signatures')
                        .sort((a, b) => {
                          const posA = fieldLayout[a.name]?.position || 999;
                          const posB = fieldLayout[b.name]?.position || 999;
                          return posA - posB;
                        })
                        .map((field: FieldDefinition) => {
                          const fieldConfig = fieldLayout[field.name];
                          const colSpan = fieldConfig?.colSpan || 'half';
                          const colSpanClass = getColSpanClass(colSpan, recommendedColumns);
                          const fieldValue = formData[field.name as keyof typeof formData];
                          
                          return (
                            <div key={field.name} className={`${colSpanClass} w-full`} data-error={!!errors[field.name]}>
                              <FieldWithCustomInput
                                field={field}
                                value={formData[field.name as keyof typeof formData] || ""}
                                onChange={(value) => updateField(field.name, value)}
                                onOtherChange={(value) => updateOtherField(field.name, value)}
                                formData={formData}
                                error={errors[field.name]}
                              />
                            </div>
                          );
                        })
                      }
                    </div>
                  );
                })()}
                
                {/* Inline Conditional Signature Fields */}
                {formData.signed === 'yes' && formData.numberOfSignatures && parseInt(formData.numberOfSignatures) > 0 && (
                  <div className="space-y-3 bg-blue-50 p-4 rounded-lg">
                    <h4 className="font-semibold text-sm text-blue-900">Signatures</h4>
                    <div className="space-y-2">
                      {Array.from({ length: parseInt(formData.numberOfSignatures) }).map((_, index) => (
                        <div key={`signature-${index}`}>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Signature {index + 1}
                          </label>
                          <input
                            type="text"
                            value={(formData.signatures && Array.isArray(formData.signatures) && formData.signatures[index]) || ""}
                            onChange={(e) => {
                              const signatures = Array.isArray(formData.signatures) ? [...formData.signatures] : [];
                              signatures[index] = e.target.value;
                              updateField('signatures', signatures);
                            }}
                            placeholder={`Enter name for signature ${index + 1}`}
                            className="w-full px-3 py-2 border border-gray-300 rounded-md bg-white text-black focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </CollapsibleFormSection>

            {/* Optional Fields Section */}
            {allFields.filter((f: FieldDefinition) => f.requirement === "optional" && f.name !== "description" && shouldShowField(f)).length > 0 && (
            <CollapsibleFormSection title="4. Optional Fields" defaultExpanded={true} fieldCount={allFields.filter((f: FieldDefinition) => f.requirement === "optional" && f.name !== "description").length}>
                <div className="space-y-4 w-full">
                  {(() => {
                    const layoutKey = `${formData.category}_${formData.itemType}`;
                    const layoutConfig = getLayoutConfig(layoutKey);
                    console.log('Optional Fields Debug:', { layoutKey, layoutConfig, optionalColumns: layoutConfig?.sections?.optional?.columns });
                    const optionalColumns = layoutConfig?.sections?.optional?.columns || 1;
                    const fieldLayout = layoutConfig?.sections?.optional?.fieldLayout || {};
                    const gap = layoutConfig?.spacing?.gap || 'gap-6';
                    
                    return (
                      <div className={`grid ${getGridColumnsClass(optionalColumns)} ${gap} w-full`}>
                        {allFields
                          .filter((f: FieldDefinition) => f.requirement === "optional" && shouldShowField(f))
                          .sort((a, b) => {
                            const posA = fieldLayout[a.name]?.position || 999;
                            const posB = fieldLayout[b.name]?.position || 999;
                            return posA - posB;
                          })
                          .map((field: FieldDefinition) => {
                            const fieldConfig = fieldLayout[field.name];
                            const colSpan = fieldConfig?.colSpan || 'full';
                            const colSpanClass = getColSpanClass(colSpan, optionalColumns);
                            
                            return (
                              <div key={field.name} className={`${colSpanClass} w-full`} data-error={!!errors[field.name]}>
                                <DynamicFieldRenderer
                                  field={field}
                                  value={formData[field.name as keyof typeof formData] || ""}
                                  onChange={(value) => updateField(field.name, value)}
                                  onOtherChange={(value) => updateOtherField(field.name, value)}
                                  showOtherInput={field.supportsOther && formData[field.name as keyof typeof formData] === 'Other'}
                                  otherValue={formData[`custom${field.name.charAt(0).toUpperCase() + field.name.slice(1)}` as keyof typeof formData] as string || ""}
                                  error={errors[field.name]}
                                />
                              </div>
                            );
                          })
                        }
                      </div>
                    );
                  })()}
                </div>
            </CollapsibleFormSection>
            )}

            {/* Shipping Section */}
            <CollapsibleFormSection title={allFields.filter((f: FieldDefinition) => f.requirement === "optional" && shouldShowField(f)).length > 0 ? "5. Shipping *" : "4. Shipping *"} defaultExpanded={true} fieldCount={1}>
              <div className="space-y-4">
                <DynamicFieldRenderer
                  field={{
                    name: "shippingAvailable",
                    label: "",
                    inputType: "dropdown",
                    requirement: "required",
                    dropdownOptions: ["yes", "local_only", "in_person_only"],
                    displayLabels: { 'yes': 'Yes', 'local_only': 'Local Only', 'in_person_only': 'In Person Only' },
                  }}
                  value={formData.shippingAvailable || ""}
                  onChange={(value) => updateField("shippingAvailable", value)}
                  onOtherChange={() => {}}
                  error={errors.shippingAvailable}
                />
              </div>
            </CollapsibleFormSection>

            {/* Description Section */}
            <CollapsibleFormSection title={allFields.filter((f: FieldDefinition) => f.requirement === "optional" && shouldShowField(f)).length > 0 ? "6. Description *" : "5. Description *"} defaultExpanded={true} fieldCount={1}>
              <div className="w-full">
                <DynamicFieldRenderer
                  field={{
                    name: "description",
                    label: "",
                    inputType: "textarea",
                    requirement: "required",
                  }}
                  value={formData.description || ""}
                  onChange={(value) => updateField("description", value)}
                  onOtherChange={() => {}}
                  error={errors.description}
                />
              </div>
            </CollapsibleFormSection>

            {/* Action Buttons - Inside form content */}
            <div className="mt-8 flex flex-wrap justify-center gap-4 pb-20">
              <Button variant="outline" type="button" onClick={handleSaveDraft} disabled={saveDraftMutation.isPending}>
                {saveDraftMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isDraftMode ? "Save as New Draft" : "Save as Draft"}
              </Button>
              {isDraftMode ? <>
                <Button type="submit" name="draftAction" value="update" variant="outline" disabled={updateDraftMutation.isPending || publishDraftMutation.isPending}>
                  {updateDraftMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Update Existing Draft
                </Button>
                <Button type="submit" name="draftAction" value="submit" className="bg-blue-600 text-white hover:bg-blue-700" disabled={updateDraftMutation.isPending || publishDraftMutation.isPending}>
                  {publishDraftMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Submit Collectible
                </Button>
              </> : <Button type="submit" className="bg-blue-600 text-white hover:bg-blue-700" disabled={createListingMutation.isPending || updateListingMutation.isPending}>
                {(createListingMutation.isPending || updateListingMutation.isPending) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isEditMode ? "Update Listing" : "Submit Collectible"}
              </Button>}
            </div>
          </form>
        </div>

        {/* The panel stays at its established desktop position and returns to normal flow on phones. */}
        <div className="mt-8 w-full lg:absolute lg:top-12 lg:-right-4 lg:z-10 lg:w-80">
            <div className="rounded-lg border border-white/20 bg-white/5 p-4 backdrop-blur sm:p-6">
              <h3 className="mb-4 text-lg font-semibold text-white">{allFields.filter((f: FieldDefinition) => f.requirement === "optional" && shouldShowField(f)).length > 0 ? "7. Photos *" : "6. Photos *"}</h3>

              {/* Drag and Drop Area */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.currentTarget.classList.add('bg-blue-500/20', 'border-blue-500');
                }}
                onDragLeave={(e) => {
                  e.currentTarget.classList.remove('bg-blue-500/20', 'border-blue-500');
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.currentTarget.classList.remove('bg-blue-500/20', 'border-blue-500');
                  const files = Array.from(e.dataTransfer.files).filter((file) => file.type.startsWith('image/'));
                  if (files.length > 0) {
                    handlePhotos({ target: { files } } as any);
                  }
                }}
                className="mb-4 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-white/20 p-6 transition-colors hover:border-white/40"
              >
                <Upload className="mb-2 h-8 w-8 text-white/50" />
                <p className="text-sm text-white/70">Drag and drop photos here</p>
                <p className="text-xs text-white/50">or use the button below</p>
              </div>

              {/* Photo Error Display */}
              {errors.photos && (
                <div className="mb-4 flex items-center gap-2 text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                  <span>⚠️</span>
                  <span>{errors.photos}</span>
                </div>
              )}

              {/* Photo Preview Grid */}
              <div className="mb-4 space-y-2">
                <div className="flex items-center justify-between">
                  {photos.length > 0 && (
                    <p className="text-xs text-yellow-400">💡 Click on a photo to set it as your cover photo (highlighted with yellow border)</p>
                  )}
                  <p className="text-xs font-semibold text-slate-400">{photos.length} of 10</p>
                </div>
                {photos.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {photos.map((photo, index) => (
                      <div
                        key={index}
                        className={`relative cursor-pointer overflow-hidden rounded-lg border-2 transition-all ${
                          index === primaryPhotoIndex ? "border-yellow-400 ring-2 ring-yellow-400/50" : "border-white/20 hover:border-white/40"
                        }`}
                        onClick={() => setPrimaryPhotoIndex(index)}
                      >
                        <img src={photo.previewUrl} alt={`Photo ${index + 1}`} className="h-24 w-full object-cover" />
                        {index === primaryPhotoIndex && <div className="absolute inset-0 bg-yellow-400/10" />}
                        {(
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeletePhoto(index);
                            }}
                            className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors"
                            title="Delete photo"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex h-32 items-center justify-center rounded-lg border-2 border-dashed border-white/20">
                    <span className="text-sm text-white/50">No photos yet</span>
                  </div>
                )}
              </div>

              {/* Mobile source choices keep the camera and library actions clear. */}
              <div className="grid grid-cols-2 gap-2 md:hidden">
                <label className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-semibold transition-colors ${
                  photos.length >= 10
                    ? 'bg-slate-500 cursor-not-allowed opacity-50'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}>
                  <Camera className="mr-1.5 h-4 w-4" />
                  Take Photo
                  <input type="file" accept="image/*" capture="environment" onChange={handlePhotos} className="hidden" disabled={photos.length >= 10} />
                </label>
                <label className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-semibold transition-colors ${
                  photos.length >= 10
                    ? 'bg-slate-500 cursor-not-allowed opacity-50'
                    : 'bg-slate-700 hover:bg-slate-600'
                }`}>
                  <ImagePlus className="mr-1.5 h-4 w-4" />
                  Choose from Library
                  <input type="file" multiple accept="image/*" onChange={handlePhotos} className="hidden" disabled={photos.length >= 10} />
                </label>
              </div>

              {/* Desktop retains the established file-picker upload control. */}
              <label className={`hidden cursor-pointer items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-colors md:flex ${
                photos.length >= 10
                  ? 'bg-slate-500 cursor-not-allowed opacity-50'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}>
                <Upload className="mr-2 h-4 w-4" />
                Upload Photos
                <input type="file" multiple accept="image/*" onChange={handlePhotos} className="hidden" disabled={photos.length >= 10} />
              </label>

              <p className="mt-2 text-xs text-white/50">
                {photos.length >= 10 ? 'Maximum 10 photos reached' : 'At least 1 photo required'}
              </p>
            </div>
          </div>



      {/* Spacer for fixed button bar */}
      <div className="h-20" />
    </div>
  </div>
);
}
